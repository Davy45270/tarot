import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { forbidden, scanBrand } from './brand-guard-scan.js';

it('contrôle les fichiers du projet et les messages des commits disponibles', () => {
    expect(scanBrand(process.cwd())).toEqual({ files: [], commits: [] });
});

it('repère une marque interdite dans une copie sans historique', () => {
    const archive = mkdtempSync(join(tmpdir(), 'tarot-garde-'));
    try {
        mkdirSync(join(archive, 'docs'));
        for (const path of ['.gitignore', 'LICENSE', 'docs/regles-choix.md']) {
            copyFileSync(path, join(archive, path));
        }
        appendFileSync(join(archive, '.gitignore'), '\n# Motifs de contrôle\n\ntrace-?.txt\nbrouillons/\n');
        const address = ['https:', '', ['registre', 'internal'].join('.'), 'paquets\n'].join('/');
        mkdirSync(join(archive, '.home/.npm/_logs'), { recursive: true });
        mkdirSync(join(archive, 'docs/brouillons'));
        for (const path of ['.home/.npm/_logs/x.log', '.home/config', 'npm-ci.log',
            'docs/trace-a.txt', 'docs/brouillons/controle.md']) {
            writeFileSync(join(archive, path), address);
        }
        writeFileSync(join(archive, 'docs/icone.png'), Buffer.from(`\0${address}`));
        expect(scanBrand(archive)).toEqual({ files: [], commits: [] });

        const path = 'docs/controle.md';
        writeFileSync(join(archive, path), `Marque : ${['Git', 'Lab'].join('')}\n`);
        expect(scanBrand(archive)).toEqual({ files: [`${path}:1`], commits: [] });
        writeFileSync(join(archive, path), 'OpenCade Tarot\n');
        expect(scanBrand(archive)).toEqual({ files: [], commits: [] });

        writeFileSync(join(archive, 'docs/trace-ab.txt'), address);
        writeFileSync(join(archive, 'brouillons'), address);
        expect(scanBrand(archive).files.sort()).toEqual(['brouillons:1', 'docs/trace-ab.txt:1']);
    } finally {
        rmSync(archive, { recursive: true, force: true });
    }
});

it('réserve à .woodpecker/ l’exemption pour les adresses et l’infrastructure', () => {
    for (const line of [`host: ${['tank', '01'].join('')}`, `host: ${[10, 0, 0, 1].join('.')}`]) {
        expect(forbidden(line, '.woodpecker/checks.yml')).toBe(false);
        expect(forbidden(line, '.woodpecker-backup/checks.yml')).toBe(true);
        expect(forbidden(line, 'docs/ci.md')).toBe(true);
    }
    expect(forbidden(['ABC', '123'].join('-'), '.woodpecker/checks.yml')).toBe(true);
});

it('repère les identifiants, les adresses et les forges', () => {
    for (const value of [['ABC', '123'].join('-'), [10, 0, 0, 1].join('.'), ['code', 'internal'].join('.'),
        ['Git', 'Lab'].join(''), ['fd00', '', '1'].join(':'), ['tank', '01'].join('')]) expect(forbidden(value)).toBe(true);
    expect(forbidden('version 0.1.0')).toBe(false);
});
