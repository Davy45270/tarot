import { isBout, isKing, isTrump, type Card } from '../../engine/cards.js';
export { isLegalDiscard } from '../../engine/discard.js';

export function discardable(hand: readonly Card[], size = 6): Card[] {
    const eligible = hand.filter(card => !isBout(card) && !isKing(card));
    const ordinary = eligible.filter(card => !isTrump(card));
    return ordinary.length >= size ? ordinary : eligible;
}
