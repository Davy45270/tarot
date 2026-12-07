export const suits = ['pique', 'coeur', 'carreau', 'trefle'] as const;
export type Suit = typeof suits[number];
export type Card = `${Suit | 'atout'}:${number}` | 'excuse';

export const deck: readonly Card[] = Object.freeze([
    ...suits.flatMap(suit => Array.from({ length: 14 }, (_, i): Card => `${suit}:${i + 1}`)),
    ...Array.from({ length: 21 }, (_, i): Card => `atout:${i + 1}`),
    'excuse'
]);

export const suitOf = (card: Card): Suit | 'atout' | 'excuse' =>
    card.split(':')[0] as Suit | 'atout' | 'excuse';
export const rankOf = (card: Card): number => Number(card.split(':')[1]);
export const isTrump = (card: Card): boolean => suitOf(card) === 'atout';
export const isBout = (card: Card): boolean =>
    card === 'excuse' || card === 'atout:1' || card === 'atout:21';
export const isKing = (card: Card): boolean => !isTrump(card) && rankOf(card) === 14;

export function halfPoints(card: Card): number {
    if (isBout(card)) return 9;
    if (isTrump(card)) return 1;
    return Math.max(1, 2 * rankOf(card) - 19);
}
