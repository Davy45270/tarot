import { applyAction, campOf, type Action } from '../engine/index.js';
import { getNonDiscardActions } from '../engine/game.js';
import type { RngState } from '../engine/rng.js';
import type { PlayerCount } from '../engine/variants.js';
import type { Position, WeightedDraw } from './search.js';

export const endgameHandLimit: Readonly<Record<PlayerCount, number>> = { 3: 5, 4: 4, 5: 3 };

interface Entry {
    score: number;
    bound: 'exact' | 'lower' | 'upper';
}

function solve(sample: Position, actions: readonly Action[], stop: () => boolean): number[] | undefined {
    const table = new Map<string, Entry>();
    const prefix = sample.tricks.length;

    function key(state: Position): string {
        const completed = state.tricks.slice(prefix);
        // Le préfixe public est fixe. L'ordre des plis terminés est sans effet,
        // sauf le dernier, qui peut compter pour le Petit au bout en cas de chelem.
        const tricks = completed.map(({ plays, winner }) => [winner, plays.map(({ player, card }) =>
            `${player}:${card}`).sort().join(',')].join('/'));
        const last = tricks.pop();
        return JSON.stringify([state.turn, state.hands, state.currentTrick, last, tricks.sort()]);
    }

    function evaluate(state: Position, alpha: number, beta: number): number | undefined {
        if (stop()) return;
        if (state.lastScore) return state.lastScore.total;
        if (state.turn === null) return;

        const position = key(state);
        const cached = table.get(position);
        if (cached?.bound === 'exact') return cached.score;
        if (cached?.bound === 'lower') alpha = Math.max(alpha, cached.score);
        if (cached?.bound === 'upper') beta = Math.min(beta, cached.score);
        if (alpha >= beta && cached) return cached.score;

        const initialAlpha = alpha;
        const initialBeta = beta;
        const attack = campOf(state, state.turn) === 'attack';
        let best = attack ? -Infinity : Infinity;
        for (const action of getNonDiscardActions(state, state.turn)) {
            if (action.type !== 'play') continue;
            const result = applyAction(state, action);
            if (!result.ok) return;
            const score = evaluate(result.state, alpha, beta);
            if (score === undefined) return;
            if (attack) {
                best = Math.max(best, score);
                alpha = Math.max(alpha, best);
            } else {
                best = Math.min(best, score);
                beta = Math.min(beta, best);
            }
            if (alpha >= beta) break;
        }
        table.set(position, { score: best, bound: best <= initialAlpha ? 'upper' : best >= initialBeta ? 'lower' : 'exact' });
        return best;
    }

    const sign = campOf(sample, actions[0]!.player) === 'attack' ? 1 : -1;
    const scores: number[] = [];
    for (const action of actions) {
        if (stop()) return;
        const result = applyAction(sample, action);
        if (!result.ok) return;
        const score = evaluate(result.state, -Infinity, Infinity);
        if (score === undefined) return;
        scores.push(sign * score);
    }
    return scores;
}

/** Chaque tirage terminé donne une valeur minimax pour toutes les cartes racine. */
export function searchEndgame(actions: readonly Action[], memory: RngState, draw: WeightedDraw,
    stop: () => boolean, samples: number): [Action, RngState] | undefined {
    const totals = actions.map(() => 0);
    let rng = memory;
    let committed: RngState | undefined;
    for (let attempt = 0; attempt < samples && !stop(); attempt++) {
        const [sample, next, weight] = draw(rng, stop);
        rng = next;
        if (!sample) continue;
        const scores = solve(sample, actions, stop);
        if (!scores || stop()) continue;
        for (const [index, score] of scores.entries()) totals[index]! += weight * score;
        committed = rng;
    }
    if (!committed) return;
    // Le dénominateur de la moyenne pondérée est commun à toutes les actions.
    const best = totals.reduce((winner, score, index) => score > totals[winner]! ? index : winner, 0);
    return [actions[best]!, committed];
}
