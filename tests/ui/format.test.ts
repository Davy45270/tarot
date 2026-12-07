import { expect, it } from 'vitest';
import { points } from '../../src/ui/game/format.js';

it('rend les demi-points, le zéro et les signes au format français', () => {
    expect([points(25), points(-50), points(150, true), points(0, true)]).toEqual(['12,5', '−25', '+75', '0']);
});
