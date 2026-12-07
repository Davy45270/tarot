import { handValue } from '../src/ai/heuristic.js';
import { halfPoints, rankOf, suits, suitOf, type Card } from '../src/engine/cards.js';
import { campOf } from '../src/engine/camps.js';
import type { Action, GameState, PlayerId, PlayerView } from '../src/engine/index.js';
import type { RoundScore } from '../src/engine/scoring.js';
import type { PlayerCount } from '../src/engine/variants.js';

function average(sum: number, count: number) {
    return count ? sum / count : null;
}

const emptyCounts = () => ({
    passes: 0,
    passedHandValues: 0,
    takes: 0,
    takenHandValues: 0,
    takingPoints: 0,
    discards: 0,
    discardedHalfPoints: 0,
    createdVoids: 0,
    unguardedHonors: 0,
    marginHalfPoints: 0,
    tricksWon: 0,
    petitAuBoutWon: 0,
    petitAuBoutLost: 0,
    defenses: 0,
    defendingPoints: 0,
    partnerships: 0,
    partnerPoints: 0,
    defenseHalfPoints: 0,
    capturedPetit: 0,
    eligiblePlays: 0,
    playErrors: 0,
    errors: 0,
});

export type BreakdownCounts = ReturnType<typeof emptyCounts>;

export class Breakdown {
    readonly counts = emptyCounts();

    merge(counts: BreakdownCounts) {
        for (const key of Object.keys(this.counts) as (keyof BreakdownCounts)[]) this.counts[key] += counts[key];
    }

    observeDecision(view: PlayerView<PlayerCount>, action: Action, error: boolean) {
        this.counts.errors += Number(error);
        if (action.type === 'play' && view.legalActions.length > 1) {
            this.counts.eligiblePlays++;
            this.counts.playErrors += Number(error);
        }
        if (action.type === 'bid' && action.bid === 'pass') {
            this.counts.passes++;
            this.counts.passedHandValues += handValue(view.hand);
        }
        if (action.type === 'discard') {
            this.counts.discards++;
            this.counts.discardedHalfPoints += action.cards.reduce((sum, card) => sum + halfPoints(card), 0);
            const remaining = view.hand.filter(card => !action.cards.includes(card));
            for (const suit of suits) {
                const cards = remaining.filter(card => suitOf(card) === suit);
                if (!cards.length && action.cards.some(card => suitOf(card) === suit)) this.counts.createdVoids++;
                if (cards.length === 1 && rankOf(cards[0]!) >= 13) this.counts.unguardedHonors++;
            }
        }
    }

    observeScore(player: PlayerId, hand: readonly Card[], state: GameState<PlayerCount>, score: RoundScore) {
        const points = score.scores[player]! / 2;
        if (player === score.taker) {
            this.counts.takes++;
            this.counts.takenHandValues += handValue(hand);
            this.counts.takingPoints += points;
            this.counts.marginHalfPoints += score.takerHalfPoints - score.target;
            this.counts.tricksWon += state.tricks.filter(trick => campOf(state, trick.winner) === 'attack').length;
            this.counts.petitAuBoutWon += Number(score.petitAuBout > 0);
            this.counts.petitAuBoutLost += Number(score.petitAuBout < 0);
        } else if (player === score.partner) {
            this.counts.partnerships++;
            this.counts.partnerPoints += points;
        } else {
            this.counts.defenses++;
            this.counts.defendingPoints += points;
            this.counts.defenseHalfPoints += score.defenseHalfPoints;
            this.counts.capturedPetit += Number(state.tricks.some(trick => campOf(state, trick.winner) === 'defense' &&
                trick.plays.some(play => play.player === score.taker && play.card === 'atout:1')));
        }
    }

    summarize(deals: number, successByContract: Record<string, { takes: number; wins: number; successPercent: number | null }>,
        players: PlayerCount) {
        return {
            bidding: {
                byContract: Object.fromEntries(Object.entries(successByContract).map(([contract, result]) =>
                    [contract, { ...result, takeFrequency: result.takes / deals }])),
                passes: this.counts.passes,
                meanTakenHandValue: average(this.counts.takenHandValues, this.counts.takes),
                meanPassedHandValue: average(this.counts.passedHandValues, this.counts.passes),
                meanScore: average(this.counts.takingPoints, this.counts.takes)
            },
            discard: {
                count: this.counts.discards,
                meanCardPoints: average(this.counts.discardedHalfPoints / 2, this.counts.discards),
                meanCreatedVoids: average(this.counts.createdVoids, this.counts.discards),
                meanUnguardedHonors: average(this.counts.unguardedHonors, this.counts.discards)
            },
            takerPlay: {
                meanMargin: average(this.counts.marginHalfPoints / 2, this.counts.takes),
                meanTricksWon: average(this.counts.tricksWon, this.counts.takes),
                petitAuBoutWon: this.counts.petitAuBoutWon,
                petitAuBoutLost: this.counts.petitAuBoutLost
            },
            defense: {
                count: this.counts.defenses,
                meanScore: average(this.counts.defendingPoints, this.counts.defenses),
                meanCampCardPoints: average(this.counts.defenseHalfPoints / 2, this.counts.defenses),
                capturedPetit: this.counts.capturedPetit
            },
            scoreContribution: {
                takingTotal: this.counts.takingPoints,
                defendingTotal: this.counts.defendingPoints,
                takingPerDeal: this.counts.takingPoints / deals,
                defendingPerDeal: this.counts.defendingPoints / deals,
                ...(players === 5 && { partnerTotal: this.counts.partnerPoints, partnerPerDeal: this.counts.partnerPoints / deals })
            },
            ...(players === 5 && { partner: { count: this.counts.partnerships, meanScore: average(this.counts.partnerPoints, this.counts.partnerships) } }),
            errors: {
                total: this.counts.errors,
                eligiblePlays: this.counts.eligiblePlays,
                playErrors: this.counts.playErrors,
                playErrorPercent: average(100 * this.counts.playErrors, this.counts.eligiblePlays)
            }
        };
    }
}
