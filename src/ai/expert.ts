import type { Action } from '../engine/index.js';
import type { Card } from '../engine/cards.js';
import { campOf } from '../engine/camps.js';
import { shuffle } from '../engine/rng.js';
import { chooseConfirmedHeuristic } from './confirmed.js';
import { withoutDiagnostics, type DiagnosticChoose } from './policy.js';
import { createBidSampler } from './bid-inference.js';
import { compareActions, rollout, searchStop } from './search.js';

type Discard = Extract<Action, { type: 'discard' }>;
const maxDiscardCandidates = 4;
const maxBatches = 1024;

function nearbyDiscards(action: Discard, pool: readonly Card[]): Discard[] {
    const kept = pool.filter(card => !action.cards.includes(card));
    return action.cards.flatMap((card, index) => pool.includes(card)
        ? kept.map(replacement => ({ ...action, cards: action.cards.map((item, at) => at === index ? replacement : item) }))
        : []);
}

export const expertPolicy: DiagnosticChoose = (view, memory, budget) => {
    const [fallback, originalRng] = chooseConfirmedHeuristic(view, memory);
    if (fallback.type === 'bid' || (fallback.type === 'discard' && !budget)) return [fallback, originalRng, false];

    const stop = searchStop(budget);
    if (stop()) return [fallback, originalRng, false];

    let rng = originalRng;
    let candidates: Action[];
    if (fallback.type === 'discard') {
        const [alternatives, next] = shuffle(nearbyDiscards(fallback, view.discardOptions!.pool), rng);
        rng = next;
        candidates = [fallback, ...alternatives.slice(0, maxDiscardCandidates - 1)];
    } else {
        // À égalité, la décision de Confirmé passe en premier.
        const actions = view.legalActions.filter(action => action.type !== 'finish');
        candidates = [fallback, ...actions.filter(action => action !== fallback)];
    }
    if (candidates.length < 2 || stop()) return [fallback, originalRng, false];

    const draw = createBidSampler(view);
    return compareActions(candidates, originalRng, rng, draw,
        (sample, action) => rollout(sample, action, chooseConfirmedHeuristic, stop, state => {
            const score = state.lastScore;
            if (score) return campOf(state, action.player) === 'attack' ? score.total : -score.total;
        }), budget ? maxBatches : 4, stop);
};

export const chooseExpert = withoutDiagnostics(expertPolicy);
