import { isBout, isKing, isTrump, type Card } from './cards.js';
import { dogSize as defaultDogSize } from './variants.js';

const eligible = (card: Card): boolean => !isBout(card) && !isKing(card);
const ordinary = (card: Card): boolean => eligible(card) && !isTrump(card);

export function combinations(cards: readonly Card[], size: number): Card[][] {
    const result: Card[][] = [];
    const selected: Card[] = [];
    function visit(start: number): void {
        if (selected.length === size) {
            result.push([...selected]);
            return;
        }
        for (let i = start; i <= cards.length - (size - selected.length); i++) {
            selected.push(cards[i]!);
            visit(i + 1);
            selected.pop();
        }
    }
    visit(0);
    return result;
}

export interface DiscardOptions {
    required: Card[];
    pool: Card[];
    choose: number;
    count: number;
}

function binomial(total: number, choose: number): number {
    let count = 1;
    for (let index = 1; index <= choose; index++) count = count * (total - index + 1) / index;
    return count;
}

export function discardOptions(hand: readonly Card[], size: number): DiscardOptions {
    const plain = hand.filter(ordinary);
    const required = plain.length < size ? plain : [];
    const pool = plain.length < size ? hand.filter(card => eligible(card) && isTrump(card)) : plain;
    const choose = size - required.length;
    return { required, pool, choose, count: binomial(pool.length, choose) };
}

/** Retrouve la combinaison du rang demandé dans l'ordre de legalDiscards. */
export function discardAt({ required, pool, choose, count }: DiscardOptions, index: number): Card[] {
    if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('Rang d’écart invalide');
    const cards = [...required];
    for (let offset = 0; choose > 0; offset++) {
        const block = binomial(pool.length - offset - 1, choose - 1);
        if (index >= block) {
            index -= block;
        } else {
            cards.push(pool[offset]!);
            choose--;
        }
    }
    return cards;
}

export function legalDiscards(hand: readonly Card[], dogSize: number = defaultDogSize): Card[][] {
    const { required, pool, choose } = discardOptions(hand, dogSize);
    const choices = combinations(pool, choose);
    return required.length ? choices.map(cards => required.concat(cards)) : choices;
}

export function isLegalDiscard(hand: readonly Card[], cards: readonly Card[], dogSize: number = defaultDogSize): boolean {
    return cards.length === dogSize
        && new Set(cards).size === dogSize
        && cards.every(card => hand.includes(card) && eligible(card))
        && cards.filter(ordinary).length === Math.min(dogSize, hand.filter(ordinary).length);
}
