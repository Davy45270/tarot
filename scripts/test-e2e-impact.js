import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { select } from './e2e-impact.js';

const spec = name => `tests/e2e/${name}.spec.ts`;
const projects = ['chromium-mobile', 'firefox-mobile', 'webkit-mobile', 'chromium-desktop'];
const run = (args, env = process.env) => spawnSync(process.execPath, ['scripts/e2e-impact.js', ...args], { encoding: 'utf8', env });
const checkList = input => spawnSync(process.execPath, ['scripts/e2e-liste.js', spec('partie')], { encoding: 'utf8', input });

test('les commandes Playwright de la CI évitent le séparateur --', () => {
    const directory = '.woodpecker';
    const separator = /\bplaywright\s+test\s+--(?=\s|$|["';|&])/;
    for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) {
            const file = join(entry.parentPath, entry.name);
            assert.doesNotMatch(readFileSync(file, 'utf8'), separator, file);
        }
    }
});

test('accepte les fichiers sélectionnés et déduplique les projets Playwright', () => {
    const result = checkList('Listing tests:\n'
        + '  [chromium-mobile] › partie.spec.ts:1:2 › jouer\n'
        + '  [firefox-mobile] › partie.spec.ts:1:2 › jouer\n'
        + 'Total: 2 tests in 1 file\n');
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1 fichier/);
});

test('refuse un fichier Playwright hors sélection', () => {
    const result = checkList('Listing tests:\n'
        + '  [chromium-mobile] › partie.spec.ts:1:2 › jouer\n'
        + '  [chromium-mobile] › reprise.spec.ts:3:4 › reprendre\n');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /hors sélection : reprise\.spec\.ts/);
});

test('refuse une liste Playwright vide pour une sélection non vide', () => {
    const result = checkList('');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /aucun fichier listé/);
});

test('N0 ignore la documentation, les tests unitaires et le simulateur', () => {
    const { level, specs, projects: selected } = select([
        'docs/image.png', 'AGENTS.md', 'LICENSE', 'tests/engine.test.ts', 'tests/ui/jeu.test.tsx', 'simulator/simulate.ts'
    ]);
    assert.deepEqual({ level, specs, selected }, { level: 'N0', specs: [], selected: [] });
});

test('N1 applique la table par zone et cible les quatre projets', () => {
    for (const [file, names] of [
        ['src/ui/screens/Settings.tsx', ['a11y', 'partie', 'plein-ecran', 'reglages']],
        ['src/ui/table/Hand.tsx', ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/table/Table.tsx', ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/cards/cards.tsx', ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/style.css', ['a11y', 'partie', 'plein-ecran', 'reglages']],
        ['src/persistence/db.ts', ['reprise']],
        ['src/pwa/vite-env.d.ts', ['hors-ligne']],
        ['vite.config.ts', ['hors-ligne']],
        ['pwa-manifest.ts', ['hors-ligne']],
        ['public/icons/tarot-192.png', ['hors-ligne']],
        ['src/ui/screens/Home.tsx', ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/screens/Score.tsx', ['partie', 'plein-ecran']],
        ['src/ui/screens/App.tsx', ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/game/settings.ts', ['a11y', 'partie', 'plein-ecran', 'reglages']],
        ['src/ui/game/durations.ts', ['partie', 'reglages']],
        ['src/ui/game/discard.ts', ['partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/game/trumps.ts', ['plein-ecran', 'reglages']],
        ['src/ui/game/SaveStatus.tsx', ['partie', 'reprise']],
        ['src/ui/game/format.ts', ['partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/game/controller.ts', ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
        ['src/ui/main.tsx', ['a11y', 'partie']],
        ['index.html', ['a11y', 'hors-ligne', 'partie']],
        ['src/engine/index.ts', ['partie']],
        ['src/ai/index.ts', ['partie']],
        [spec('a11y'), ['a11y']],
    ]) {
        const result = select([file]);
        assert.equal(result.level, 'N1', file);
        assert.deepEqual(result.specs, names.map(spec), file);
        assert.deepEqual(result.projects, projects, file);
    }
});

test('N1 remonte les imports relatifs transitifs depuis un helper E2E', () => {
    const directory = mkdtempSync(join(tmpdir(), 'tarot-impact-'));
    try {
        mkdirSync(join(directory, 'scripts'));
        mkdirSync(join(directory, 'tests/e2e/helpers'), { recursive: true });
        copyFileSync('scripts/e2e-impact.js', join(directory, 'scripts/e2e-impact.mjs'));
        writeFileSync(join(directory, spec('partie')), "import './helpers/partie.js';");
        writeFileSync(join(directory, spec('reprise')), '');
        writeFileSync(join(directory, 'tests/e2e/helpers/partie.ts'), "export { helper } from './commun';");
        writeFileSync(join(directory, 'tests/e2e/helpers/commun.ts'), 'export const helper = true;');
        const result = spawnSync(process.execPath, ['scripts/e2e-impact.mjs', '--files', 'tests/e2e/helpers/commun.ts'],
            { cwd: directory, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /^Niveau N1 — 1 spec/);
        assert.match(result.stdout, /^Specs : tests\/e2e\/partie\.spec\.ts$/m);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('N3 seul limite le smoke à partie et à chromium-mobile', () => {
    for (const files of [null, ['.woodpecker/e2e.yml'], ['package-lock.json'], ['inconnu']]) {
        const { level, specs, projects: selected } = select(files);
        assert.deepEqual({ level, specs, selected }, { level: 'N3', specs: [spec('partie')], selected: ['chromium-mobile'] });
    }
});

test('réunit les specs N1 et le smoke N3 en conservant leurs projets', () => {
    const mixed = select(['.woodpecker/e2e.yml', 'src/persistence/db.ts']);
    assert.equal(mixed.level, 'N1');
    assert.deepEqual(mixed.specs, [spec('partie'), spec('reprise')]);
    assert.deepEqual(mixed.projects, projects);
    assert.equal(mixed.mobileSmoke, true);

    const shared = select(['.woodpecker/e2e.yml', 'src/ui/style.css']);
    assert.deepEqual(shared.specs, ['a11y', 'partie', 'plein-ecran', 'reglages'].map(spec));
    assert.equal(shared.mobileSmoke, false);
});

test('refuse la suite complète, même en présence de fichiers N3', () => {
    const allSpecs = readdirSync('tests/e2e').filter(file => file.endsWith('.spec.ts')).map(file => `tests/e2e/${file}`);
    const changed = run(['--files', ...allSpecs.filter(path => path !== spec('partie')), '.woodpecker/e2e.yml']);
    const explicit = run(['--specs', ...allSpecs]);
    for (const result of [changed, explicit]) {
        assert.equal(result.status, 1);
        assert.match(result.stderr, /toute la suite E2E/);
    }
});

test('valide et déduplique la liste de specs explicite', () => {
    assert.deepEqual(select(null, [spec('reprise'), spec('reprise')]).specs, [spec('reprise')]);
    for (const value of ['tests/e2e/absente.spec.ts', '.*', '']) {
        const invalid = run(['--specs', value]);
        assert.equal(invalid.status, 1);
        assert.match(invalid.stderr, /refus/i);
    }
});

test('écrit la sélection et la restriction du smoke pour la CI', () => {
    const directory = mkdtempSync(join(tmpdir(), 'tarot-impact-'));
    try {
        const output = join(directory, 'selection');
        writeFileSync(output, '');
        const result = run(['--files', 'src/persistence/db.ts', '--sortie'], { ...process.env, E2E_SELECT_OUT: output });
        assert.equal(result.status, 0, result.stderr);
        assert.equal(readFileSync(output, 'utf8'),
            `level=N1\nspecs=${spec('reprise')}\nprojects=${projects.join(' ')}\ncount=1\n`);

        writeFileSync(output, '');
        const mixed = run(['--files', 'src/persistence/db.ts', '.woodpecker/e2e.yml', '--sortie'],
            { ...process.env, E2E_SELECT_OUT: output });
        assert.equal(mixed.status, 0, mixed.stderr);
        assert.equal(readFileSync(output, 'utf8'),
            `level=N1\nspecs=${spec('partie')} ${spec('reprise')}\nprojects=${projects.join(' ')}\ncount=2\nsmoke=${spec('partie')}\n`);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('refuse une comparaison de HEAD avec lui-même', () => {
    const result = run(['--base', 'HEAD', '--head', 'HEAD']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /base de comparaison est égale à la tête/);
});

test('prend les fichiers de la PR dans CI_PIPELINE_FILES', () => {
    const files = JSON.stringify(['src/ui/table/Table.tsx', 'README.md']);
    const result = run(['--fichiers-ci'], { ...process.env, CI_PIPELINE_FILES: files });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Niveau N1/);
    assert.match(result.stdout, /tests\/e2e\/plein-ecran\.spec\.ts/);
});

test('refuse CI_PIPELINE_FILES absent ou illisible', () => {
    const env = { ...process.env };
    delete env.CI_PIPELINE_FILES;
    for (const value of [undefined, '', 'pas du json', '{"a":1}', '["", "x"]']) {
        const result = run(['--fichiers-ci'], value === undefined ? env : { ...env, CI_PIPELINE_FILES: value });
        assert.equal(result.status, 1, `${value}: ${result.stdout}`);
        assert.match(result.stderr, /CI_PIPELINE_FILES/);
    }
});

test('cible les parcours de jeu, de reprise et hors ligne pour des changements de score, de sauvegarde et de spec hors ligne', () => {
    const { level, specs } = select(['src/ui/screens/Score.tsx', 'src/persistence/db.ts', spec('hors-ligne')]);
    assert.equal(level, 'N1');
    assert.deepEqual(specs, ['hors-ligne', 'partie', 'plein-ecran', 'reprise'].map(spec));
});
