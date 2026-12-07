import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const motif = '<rect x="22" y="12" width="56" height="76" rx="8" fill="#fff9eb" stroke="#e8bd78" stroke-width="2"/>'
    + '<path d="M50 24 57 42 74 50 57 58 50 76 43 58 26 50 43 42Z" fill="#664303"/>'
    + '<path d="M50 37 54 46 63 50 54 54 50 63 46 54 37 50 46 46Z" fill="#e8bd78"/>';
const namespace = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/');
mkdirSync('public/icons', { recursive: true });
for (const [name, size, scale] of [['192', 192, 1], ['512', 512, 1], ['maskable-512', 512, .85]]) {
    const inset = (100 - 100 * scale) / 2;
    const input = `<svg xmlns="${namespace}" viewBox="0 0 100 100">`
        + '<rect width="100" height="100" fill="#102f2d"/>'
        + `<g transform="translate(${inset} ${inset}) scale(${scale})">${motif}</g></svg>`;
    execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), '-o', `public/icons/tarot-${name}.png`], { input });
}
