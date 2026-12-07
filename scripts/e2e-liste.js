import console from 'node:console';
import process from 'node:process';
import { createInterface } from 'node:readline';

const racine = 'tests/e2e/';
const relatif = fichier => fichier.startsWith(racine) ? fichier.slice(racine.length) : fichier;
const selection = new Set(process.argv.slice(2).map(relatif));
const lignes = createInterface({ input: process.stdin, crlfDelay: Infinity });
const fichiers = new Set();
for await (const ligne of lignes) {
    const test = /^ {2}(?:\[[^\]]+\] › )?(.+?):\d+:\d+ › /u.exec(ligne);
    if (test) fichiers.add(relatif(test[1]));
}

const horsSelection = [...fichiers].filter(fichier => !selection.has(fichier));
if (horsSelection.length > 0) {
    console.error(`Liste Playwright refusée : fichiers hors sélection : ${horsSelection.join(', ')}.`);
    process.exitCode = 1;
} else if (fichiers.size === 0 && selection.size > 0) {
    console.error('Liste Playwright refusée : aucun fichier listé pour une sélection non vide.');
    process.exitCode = 1;
} else {
    console.log(`Liste Playwright validée : ${fichiers.size} fichier(s).`);
}
