import type { PlayerCount } from '../engine/variants.js';
import { rankOf, suitOf } from '../engine/cards.js';
import { multipliers, type Contract } from '../engine/bidding.js';
import { discardAt } from '../engine/discard.js';
import { randomInt, seedToState } from '../engine/rng.js';
import { discard, handValue, play } from './heuristic.js';
import type { Action, PlayerView } from '../engine/index.js';
import type { RngState } from '../engine/rng.js';

/** Choisit à son tour, lorsque la vue propose au moins une action légale. */
export interface DecisionBudget {
    deadline: number;
    now: () => number;
}

export type Choose = (view: PlayerView<PlayerCount>, memory?: RngState, budget?: DecisionBudget) => [Action, RngState];

const contracts = Object.keys(multipliers) as Contract[];
export type BidThresholds = readonly [petite: number, garde: number, gardeSans: number, gardeContre: number];

export const bidThresholds: Readonly<Record<PlayerCount, BidThresholds>> = {
    3: [32, 39, 55, 68],
    4: [34, 41, 57, 70],
    5: [28, 35, 51, 64]
};
export const beginnerBidNoise = 6;
export const beginnerErrorPercent = 30;

interface PolicyOptions {
    thresholds?: BidThresholds;
    bidNoise?: number;
    errorPercent?: number;
    randomPlay?: boolean;
    playCards?: typeof play;
}

/** Le troisième résultat indique un tirage dans la branche d'erreur. */
export type DiagnosticChoose = (view: PlayerView<PlayerCount>, memory?: RngState, budget?: DecisionBudget) => [Action, RngState, boolean];

export function policy({ thresholds, bidNoise = 0, errorPercent = 0, randomPlay = false, playCards = play }: PolicyOptions = {}): DiagnosticChoose {
    return (view, memory = seedToState(JSON.stringify(['heuristique', view.player, view.attempt]))) => {
        const actions = view.legalActions.filter(action => action.type !== 'finish');
        if (view.discardOptions?.count) {
            if (errorPercent > 0 && view.discardOptions.count > 1) {
                const [draw, next] = randomInt(100, memory);
                memory = next;
                if (draw < errorPercent) {
                    const [index, next] = randomInt(view.discardOptions.count, memory);
                    return [{ type: 'discard', player: view.player, cards: discardAt(view.discardOptions, index) }, next, true];
                }
            }
            return [discard(view), memory, false];
        }
        const first = actions[0];
        if (!first) throw new RangeError('Aucune action légale');
        if (first.type === 'bid') {
            let strength = handValue(view.hand);
            const limits = thresholds ?? bidThresholds[view.players];
            if (bidNoise > 0) {
                const [draw, next] = randomInt(2 * bidNoise + 1, memory);
                strength += draw - bidNoise;
                memory = next;
            }
            let chosen: Action = first;
            for (const action of actions) {
                if (action.type === 'bid' && action.bid !== 'pass'
                    && strength >= limits[contracts.indexOf(action.bid)]!) chosen = action;
            }
            return [chosen, memory, false];
        }
        if (first.type === 'call') {
            const calls = actions.filter(action => action.type === 'call')
                .map(action => ({
                    action,
                    held: Number(view.hand.includes(action.card)),
                    rank: rankOf(action.card),
                    length: view.hand.filter(card => suitOf(card) === suitOf(action.card)).length
                }))
                .sort((a, b) => a.held - b.held || b.rank - a.rank || b.length - a.length);
            return [calls[0]?.action ?? first, memory, false];
        }
        if (view.phase === 'slam') return [actions.find(action => action.type === 'slam' && !action.announce)!, memory, false];
        const handful = actions.reduce<Extract<Action, { type: 'handful' }> | undefined>((best, action) =>
            action.type === 'handful' && (!best || action.cards.length > best.cards.length) ? action : best, undefined);
        if (handful) return [handful, memory, false];
        if (randomPlay && first.type === 'play') {
            if (actions.length === 1) return [first, memory, false];
            const [index, next] = randomInt(actions.length, memory);
            return [actions[index]!, next, false];
        }
        if (errorPercent > 0 && actions.length > 1) {
            const [draw, next] = randomInt(100, memory);
            memory = next;
            if (draw < errorPercent) {
                const [index, next] = randomInt(actions.length, memory);
                return [actions[index]!, next, true];
            }
        }
        const action = playCards(view, actions.filter(action => action.type === 'play'));
        return [action, memory, false];
    };
}

export function withoutDiagnostics(choose: DiagnosticChoose): Choose {
    return (view, memory, budget) => {
        const [action, next] = choose(view, memory, budget);
        return [action, next];
    };
}

export const amateurPolicy = policy();
export const chooseAmateur = withoutDiagnostics(amateurPolicy);
export const beginnerPolicy = policy({ bidNoise: beginnerBidNoise, errorPercent: beginnerErrorPercent });
export const chooseBeginner = withoutDiagnostics(beginnerPolicy);
