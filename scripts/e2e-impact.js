import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { appendFileSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const e2e = 'tests/e2e';
const specPath = name => `${e2e}/${name}.spec.ts`;
const projects = ['chromium-mobile', 'firefox-mobile', 'webkit-mobile', 'chromium-desktop'];
const noBrowser = /^(?:docs\/|tests\/ui\/|simulator\/|tests\/[^/]+\.test\.ts$)|(?:\.md$|(?:^|\/)LICENSE[^/]*$)/;
// Le parcours hors ligne cible l’installation et la disponibilité du jeu après rechargement.
const impact = [
    [/^src\/ui\/(?:table\/|cards\/|screens\/(?:App|Home)\.tsx$|game\/controller\.ts$)/, ['a11y', 'partie', 'plein-ecran', 'reglages', 'reprise']],
    [/^src\/ui\/(?:style\.css|screens\/Settings\.tsx|game\/settings\.ts)$/, ['a11y', 'partie', 'plein-ecran', 'reglages']],
    [/^src\/ui\/screens\/Score\.tsx$/, ['partie', 'plein-ecran']],
    [/^src\/ui\/game\/(?:discard|format)\.ts$/, ['partie', 'plein-ecran', 'reglages', 'reprise']],
    [/^src\/ui\/game\/durations\.ts$/, ['partie', 'reglages']],
    [/^src\/ui\/game\/trumps\.ts$/, ['plein-ecran', 'reglages']],
    [/^src\/ui\/game\/SaveStatus\.tsx$/, ['partie', 'reprise']],
    [/^src\/persistence\//, ['reprise']],
    [/^(?:src\/pwa\/|public\/|vite\.config\.ts$|pwa-manifest\.ts$)/, ['hors-ligne']],
    [/^src\/ui\/main\.tsx$/, ['partie', 'a11y']],
    [/^index\.html$/, ['partie', 'a11y', 'hors-ligne']],
    [/^src\/(?:engine|ai)\//, ['partie']],
];
const specFile = /^tests\/e2e\/(?:[\w-]+\/)*[\w-]+\.spec\.ts$/;

function listSpecs(directory) {
    return readdirSync(join(root, directory), { withFileTypes: true }).flatMap(entry => {
        const path = `${directory}/${entry.name}`;
        if (entry.isDirectory()) return listSpecs(path);
        if (!entry.isFile() || !/\.spec\.ts$/.test(path)) return [];
        if (!specFile.test(path)) throw new Error(`Nom de spec refusé : ${path}`);
        return [path];
    });
}

function importsHelper(from, helper, visited) {
    if (visited.has(from)) return false;
    visited.add(from);
    const source = readFileSync(join(root, from), 'utf8');
    for (const [, target] of source.matchAll(/\b(?:from\s*|import\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const path = posix.join(posix.dirname(from), target);
        if (!path.startsWith(`${e2e}/`)) continue;
        const stem = path.replace(/\.js$/, '');
        for (const candidate of [path, `${stem}.ts`, `${path}.js`, `${path}/index.ts`, `${path}/index.js`]) {
            if (candidate === helper) return true;
            if (visited.has(candidate) || !/\.[jt]s$/.test(candidate)) continue;
            try {
                if (importsHelper(candidate, helper, visited)) return true;
            } catch (error) {
                if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
            }
        }
    }
    return false;
}

function classify(file, allSpecs) {
    if (allSpecs.includes(file)) return { file, level: 'N1', specs: [file] };
    if (file.startsWith(`${e2e}/`)) {
        const specs = allSpecs.filter(spec => importsHelper(spec, file, new Set()));
        if (specs.length) return { file, level: 'N1', specs };
    }
    const zone = impact.find(([pattern]) => pattern.test(file));
    if (zone) return { file, level: 'N1', specs: zone[1].map(specPath) };
    if (noBrowser.test(file)) return { file, level: 'N0', specs: [] };
    return { file, level: 'N3', specs: [specPath('partie')] };
}

function validate(specs, allSpecs) {
    const invalid = specs.filter(spec => !allSpecs.includes(spec));
    if (invalid.length) throw new Error(`Specs refusées : ${invalid.join(', ')}`);
    if (allSpecs.length && allSpecs.every(spec => specs.includes(spec))) {
        throw new Error('La sélection couvrirait toute la suite E2E : refus.');
    }
}

export function select(files, explicit) {
    const allSpecs = listSpecs(e2e);
    if (explicit) {
        const specs = [...new Set(explicit)].sort();
        validate(specs, allSpecs);
        return { level: 'N1', specs, projects, reasons: [] };
    }
    const reasons = (files ?? ['(base absente)']).map(file => classify(file, allSpecs));
    const impacted = [...new Set(reasons.flatMap(reason => reason.specs))].sort();
    validate(impacted, allSpecs);
    const n1 = reasons.filter(reason => reason.level === 'N1');
    const hasSmoke = reasons.some(reason => reason.level === 'N3');
    if (n1.length) {
        const mobileSmoke = hasSmoke && !n1.some(reason => reason.specs.includes(specPath('partie')));
        return { level: 'N1', specs: impacted, projects, reasons, mobileSmoke };
    }
    if (hasSmoke) return { level: 'N3', specs: impacted, projects: [projects[0]], reasons };
    return { level: 'N0', specs: [], projects: [], reasons };
}

function changedFiles(base, head) {
    if (!base || /^0+$/.test(base)) return null;
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    const commit = revision => git('rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`).trim();
    const tip = commit(head);
    const ancestor = git('merge-base', commit(base), tip).trim();
    if (ancestor === tip) throw new Error('La base de comparaison est égale à la tête E2E : refus.');
    return git('diff', '--name-only', '--no-renames', '-z', `${ancestor}...${tip}`, '--').split('\0').filter(Boolean);
}

function pipelineFiles(raw) {
    if (raw === undefined || raw === '') {
        throw new Error('CI_PIPELINE_FILES absent (plus de 500 fichiers ?) : lancer un pipeline manuel avec E2E_SPECS.');
    }
    let files;
    try {
        files = JSON.parse(raw);
    } catch {
        throw new Error('CI_PIPELINE_FILES illisible : refus.');
    }
    if (!Array.isArray(files) || !files.every(file => typeof file === 'string' && file !== '')) {
        throw new Error('CI_PIPELINE_FILES n’est pas une liste de chemins : refus.');
    }
    return files;
}

function main(args) {
    let base, files, explicit;
    let head = 'HEAD';
    let output;
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === '--sortie') {
            output = process.env.E2E_SELECT_OUT || '.e2e-select.out';
        } else if (arg === '--fichiers-ci') {
            files = pipelineFiles(process.env.CI_PIPELINE_FILES);
        } else if (arg === '--base' || arg === '--head') {
            const value = args[++index];
            if (value === undefined || value.startsWith('--')) throw new Error(`Valeur manquante pour ${arg}`);
            if (arg === '--base') base = value;
            else head = value;
        } else if (arg === '--files' || arg === '--specs') {
            const values = [];
            while (index + 1 < args.length && !args[index + 1].startsWith('--')) values.push(args[++index]);
            if (arg === '--files') files = values;
            else {
                explicit = values.join(' ').split(/[\s,]+/).filter(Boolean);
                if (!explicit.length) throw new Error('Liste de specs vide : refus.');
            }
        } else {
            throw new Error(`Option inconnue : ${arg}`);
        }
    }
    const changed = files ?? changedFiles(base, head);
    const result = select(changed, explicit);
    console.log(`Niveau ${result.level} — ${result.specs.length} spec(s)`);
    if (result.reasons.length) {
        for (const { file, level } of result.reasons) console.log(`  ${level} ${file}`);
    } else if (explicit) console.log('  Sélection explicite');
    if (result.specs.length) {
        console.log(`Specs : ${result.specs.join(' ')}\nProjets : ${result.projects.join(' ')}`);
    } else console.log('Aucun navigateur à lancer.');
    if (result.mobileSmoke) console.log(`Smoke : ${specPath('partie')} sur ${projects[0]} uniquement`);
    if (output) {
        const smoke = result.mobileSmoke ? `smoke=${specPath('partie')}\n` : '';
        appendFileSync(output, `level=${result.level}\nspecs=${result.specs.join(' ')}\nprojects=${result.projects.join(' ')}\ncount=${result.specs.length}\n${smoke}`);
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
