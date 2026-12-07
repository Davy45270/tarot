import { expect, it } from 'vitest';
import { deck, halfPoints, isBout } from '../src/engine/cards.js';

it('contient 78 cartes, 182 demi-points et trois bouts', () => {
    expect(deck).toHaveLength(78);
    expect(new Set(deck).size).toBe(78);
    expect(deck.reduce((sum, card) => sum + halfPoints(card), 0)).toBe(182);
    expect(deck.filter(isBout)).toEqual(['atout:1', 'atout:21', 'excuse']);
});
