import { isTrump, rankOf, suitOf, type Card } from './cards.js';
import { combinations } from './discard.js';
import { campOf, roundContext, type CampContext } from './camps.js';
import { variant, type HandfulThreshold, type PlayerCount, type PlayerId } from './variants.js';

export interface Play { player: PlayerId; card: Card }
export interface Trick { plays: Play[]; winner: PlayerId }
export const { handfulSizes } = variant(4);
export type HandfulSize = HandfulThreshold<PlayerCount>;
export interface Handful { player: PlayerId; cards: Card[]; size: HandfulSize }
export const handfulBonuses = [40, 60, 80] as const;
const demand = (plays: readonly Play[]) => plays.find(play => play.card !== 'excuse');

export function legalCards(hand: readonly Card[], plays: readonly Play[]): readonly Card[] {
    const lead = demand(plays);
    if (!lead) return hand;
    const suit = suitOf(lead.card);
    const follows = hand.filter(card => suitOf(card) === suit);
    if (suit !== 'atout' && follows.length) return [...follows, ...hand.filter(card => card === 'excuse')];
    const trumps = hand.filter(isTrump);
    if (!trumps.length) return hand;
    const highest = Math.max(0, ...plays.filter(play => isTrump(play.card)).map(play => rankOf(play.card)));
    const over = trumps.filter(card => rankOf(card) > highest);
    return [...(over.length ? over : trumps), ...hand.filter(card => card === 'excuse')];
}

export function isLegalHandful(hand: readonly Card[], cards: readonly Card[], players: PlayerCount = 4,
    discardedTrumps: readonly Card[] = []): boolean {
    const size = cards.length as HandfulSize;
    const thresholds = variant(players).handfulSizes;
    const required = size === thresholds[2] ? discardedTrumps : [];
    return thresholds.some(threshold => threshold === size) && new Set(cards).size === size
        && required.every(card => cards.includes(card))
        && cards.every(card => (hand.includes(card) || required.includes(card)) && (isTrump(card) || card === 'excuse'))
        && (!cards.includes('excuse') || hand.filter(isTrump).length + required.length === size - 1);
}

function combinationCount(count: number, size: number): number {
    if (size > count) return 0;
    let total = 1;
    for (let i = 1; i <= size; i++) total = total * (count - i + 1) / i;
    return total;
}

export function legalHandfuls(hand: readonly Card[], players: PlayerCount = 4, discardedTrumps: readonly Card[] = []): Card[][] {
    const trumps = hand.filter(isTrump);
    const thresholds = variant(players).handfulSizes;
    return thresholds.flatMap(size => {
        const required = size === thresholds[2] ? discardedTrumps : [];
        const remaining = size - required.length;
        if (trumps.length === remaining - 1 && hand.includes('excuse')) return [[...trumps, ...required, 'excuse' as const]];
        const selections = combinationCount(trumps.length, remaining) > 64
            ? [[...trumps].sort((a, b) => rankOf(a) - rankOf(b)).slice(0, remaining)]
            : combinations(trumps, remaining);
        return selections.map(cards => [...cards, ...required]);
    });
}

export function excuseWinsLast(plays: readonly Play[], prior: readonly Trick[], taker: PlayerId | CampContext): Play | undefined {
    const context = roundContext(taker);
    if (prior.length !== variant(context.players).handSize - 1) return undefined;
    const excuse = plays.find(play => play.card === 'excuse');
    return excuse && prior.every(trick => campOf(context, trick.winner) === campOf(context, excuse.player)) ? excuse : undefined;
}

export function resolveTrick(plays: Play[], prior: readonly Trick[], taker: PlayerId | CampContext): Trick {
    const special = excuseWinsLast(plays, prior, taker);
    if (special) return { plays, winner: special.player };
    const lead = demand(plays)!;
    const strength = (card: Card): number => {
        if (isTrump(card)) return 14 + rankOf(card);
        return suitOf(card) === suitOf(lead.card) ? rankOf(card) : 0;
    };
    const winner = plays.reduce((best, play) => strength(play.card) > strength(best.card) ? play : best, lead);
    return { plays, winner: winner.player };
}
