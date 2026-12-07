import { expect, it } from 'vitest';
import type { Card } from '../../src/engine/index.js';
import { discardable, isLegalDiscard } from '../../src/ui/game/discard.js';

it('protège les bouts et les rois et donne la priorité aux cartes ordinaires', () => {
    const plain: Card[] = ['coeur:1', 'coeur:2', 'coeur:3', 'pique:1', 'pique:2', 'pique:3'];
    const hand: Card[] = [...plain, 'atout:1', 'atout:2', 'atout:3', 'atout:21', 'excuse', 'coeur:14'];
    expect(discardable(hand)).toEqual(plain);
    expect(isLegalDiscard(hand, plain)).toBe(true);
    expect(isLegalDiscard(hand, [...plain.slice(1), 'atout:2'])).toBe(false);
    const short = hand.slice(1);
    expect(discardable(short)).toEqual([...plain.slice(1), 'atout:2', 'atout:3']);
    expect(isLegalDiscard(short, [...plain.slice(1), 'atout:2'])).toBe(true);
    expect(isLegalDiscard(short, [...plain.slice(2), 'atout:2', 'atout:3'])).toBe(false);
});
