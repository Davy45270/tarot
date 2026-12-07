import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { contrast } from '../contrast.js';

const css = readFileSync(new URL('../../src/ui/style.css', import.meta.url), 'utf8');

it('T14 atteint 7:1 pour les paires de couleurs du thème contrasté', () => {
    const token = (name: string) => {
        const value = css.match(new RegExp(`--contrast-${name}: #([0-9a-f]{6});`, 'i'))?.[1];
        expect(value, name).toBeDefined();
        return value!.match(/../g)!.map(channel => Number.parseInt(channel, 16));
    };
    for (const [ink, face] of [['card-ink', 'card-face'], ['card-red', 'card-face'], ['control-fg', 'control-bg'], ['primary-fg', 'primary-bg']] as const) {
        expect(contrast(token(ink), token(face)), ink).toBeGreaterThanOrEqual(7);
    }
});
