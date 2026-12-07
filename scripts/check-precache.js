import process from 'node:process';
import assert from 'node:assert/strict';
import { URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// Inspecte le manifeste généré, après le build de production.
const root = new URL('../dist/web/', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/i)?.[1];
assert(policy, 'Politique de sécurité absente du build');
const directives = new Map(policy.split(';').map(directive => {
    const [name, ...sources] = directive.trim().split(/\s+/);
    return [name, sources];
}));
for (const name of ['default-src', 'script-src', 'base-uri', 'worker-src', 'manifest-src', 'connect-src', 'style-src']) {
    assert.deepEqual(directives.get(name), ["'self'"], `Directive incorrecte : ${name}`);
}
assert.deepEqual(directives.get('object-src'), ["'none'"]);
assert.deepEqual(directives.get('img-src'), ["'self'", 'data:']);

const worker = readFileSync(new URL('sw.js', root), 'utf8');
const entries = [...worker.matchAll(/\burl:\s*"([^"]+)"/g)].map(match => match[1]);
assert(entries.length > 3, 'Precache manifest is incomplete');
const urls = [...new Set(entries)];
assert(urls.includes('index.html'), 'Missing precached entry point');
assert(urls.some(url => /^assets\/.*\.js$/.test(url)), 'Missing precached JavaScript');
assert(urls.some(url => /^assets\/worker-.*\.js$/.test(url)), 'Worker IA absent du précache');
let compressed = 0;
for (const url of urls) {
    assert(!/^(?:[a-z]+:|\/)|\.\./i.test(url), `Nonlocal precache asset: ${url}`);
    compressed += gzipSync(readFileSync(new URL(url, root)), { level: 9 }).byteLength;
}
// Budget du précache : 800 kB gzip.
assert(compressed < 800_000, `Precache exceeds 800 kB gzip: ${compressed} bytes`);
process.stdout.write(`Précache : ${urls.length} fichiers, ${compressed} octets gzip.\n`);
