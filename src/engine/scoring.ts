import { halfPoints, isBout, type Card } from './cards.js';
import { multipliers, type Contract } from './bidding.js';
import { excuseWinsLast, handfulBonuses, type Handful, type Trick } from './rules.js';
import { campOf, roundContext, type CampContext } from './camps.js';
import type { RulesVersion } from './game.js';
import { variant, type PlayerId } from './variants.js';

export interface RoundScore {
    taker: PlayerId;
    partner: PlayerId | null;
    contract: Contract;
    bouts: number;
    takerHalfPoints: number;
    defenseHalfPoints: number;
    target: number;
    won: boolean;
    margin: number;
    base: number;
    petitAuBout: number;
    handful: number;
    slam: number;
    total: number;
    scores: number[];
}

export function contractScore(points: number, bouts: number, contract: Contract) {
    const target = [112, 102, 82, 72][bouts]!;
    const won = points >= target;
    const margin = 2 * Math.ceil(Math.abs(points - target) / 2);
    return { target, won, margin, base: (won ? 1 : -1) * (50 + margin) * multipliers[contract] };
}

export function slamBonus(tricks: readonly Trick[], taker: PlayerId | CampContext, announced: boolean): number {
    const context = roundContext(taker);
    if (tricks.every(trick => campOf(context, trick.winner) === 'attack')) return announced ? 800 : 400;
    const defense = tricks.every(trick => campOf(context, trick.winner) === 'defense') ? -400 : 0;
    return defense - (announced ? 400 : 0);
}

export function petitBonus(tricks: readonly Trick[], taker: PlayerId | CampContext, contract: Contract): number {
    const context = roundContext(taker);
    const { handSize } = variant(context.players);
    const last = tricks[handSize - 1]!;
    const petitTrick = last.plays.some(play => play.card === 'atout:1') ? last
        : excuseWinsLast(last.plays, tricks.slice(0, -1), taker) ? tricks[handSize - 2]! : last;
    if (!petitTrick.plays.some(play => play.card === 'atout:1')) return 0;
    return (campOf(context, petitTrick.winner) === 'attack' ? 1 : -1) * 20 * multipliers[contract];
}

export function scoreRound(taker: PlayerId | (CampContext & { taker: PlayerId }), contract: Contract, tricks: readonly Trick[],
    reserve: readonly Card[], handfuls: readonly Handful[], announced: boolean, rulesVersion: RulesVersion = '0.4'): RoundScore {
    const context = roundContext(taker);
    const { seats, handSize, handfulSizes } = variant(context.players);
    const { partner } = context;
    let takerHalfPoints = 0;
    let defenseHalfPoints = 0;
    let bouts = 0;
    function credit(card: Card, toTaker: boolean): void {
        if (toTaker) {
            takerHalfPoints += halfPoints(card);
            if (isBout(card)) bouts++;
        } else {
            defenseHalfPoints += halfPoints(card);
        }
    }
    const slam = slamBonus(tricks, taker, announced);
    for (const card of reserve) credit(card, contract !== 'garde-contre');
    for (const [i, trick] of tricks.entries()) {
        const toWinner = campOf(context, trick.winner) === 'attack';
        for (const play of trick.plays) {
            const toOwner = campOf(context, play.player) === 'attack';
            const keepsExcuseAfterSlam = rulesVersion === '0.4' && !toOwner && slam > 0;
            if (play.card === 'excuse' && (i < handSize - 1 || keepsExcuseAfterSlam)) {
                credit(play.card, toOwner);
                if (toWinner !== toOwner) {
                    const exchange = toWinner ? 1 : -1;
                    takerHalfPoints += exchange;
                    defenseHalfPoints -= exchange;
                }
            } else {
                credit(play.card, toWinner);
            }
        }
    }
    const result = contractScore(takerHalfPoints, bouts, contract);
    const petitAuBout = petitBonus(tricks, taker, contract);
    const handfulTotal = handfuls.reduce((sum, entry) => {
        const level = handfulSizes.findIndex(size => size === entry.size);
        return sum + handfulBonuses[level]!;
    }, 0);
    const handful = result.won ? handfulTotal : -handfulTotal;
    const total = result.base + petitAuBout + handful + slam;
    return {
        taker: typeof taker === 'number' ? taker : taker.taker, partner, contract, bouts, takerHalfPoints, defenseHalfPoints, ...result,
        petitAuBout, handful: handful || 0, slam, total,
        scores: seats.map(player => total === 0 ? 0 : player === partner ? total
            : campOf(context, player) === 'attack' ? (partner === null ? seats.length - 1 : 2) * total : -total)
    };
}
