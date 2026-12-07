import { applyAction, getPlayerView, type Action, type GameState } from '../engine/index.js';
import type { RngState } from '../engine/rng.js';
import type { PlayerCount } from '../engine/variants.js';
import type { Choose, DecisionBudget } from './policy.js';

export type Position = GameState<PlayerCount>;
export type WeightedDraw = (rng: RngState, stop: () => boolean) =>
    readonly [Position | undefined, RngState, number];

export function searchStop(budget?: DecisionBudget) {
    if (!budget) return () => false;
    const remaining = budget.deadline - budget.now();
    if (remaining <= 0) return () => true;
    const cutoff = budget.deadline - Math.min(15, remaining * 0.05);
    let expired = false;
    return () => expired ||= budget.now() >= cutoff;
}

export function rollout(initial: Position, action: Action, choose: Choose, stop: () => boolean,
    evaluate: (state: Position) => number | undefined): number | undefined {
    let next = action;
    let state = initial;
    while (!stop()) {
        const result = applyAction(state, next);
        if (!result.ok || stop()) return;
        state = result.state;
        const value = evaluate(state);
        if (value !== undefined || state.turn === null) return value;
        [next] = choose(getPlayerView(state, state.turn), state.rng);
    }
}

export function compareActions(candidates: readonly Action[], originalRng: RngState, rng: RngState,
    draw: WeightedDraw, evaluate: (sample: Position, action: Action) => number | undefined,
    batches: number, stop: () => boolean): [Action, RngState, false] {
    const totals = candidates.map(() => 0);
    let totalWeight = 0;
    let committedRng = originalRng;
    for (let batch = 0; batch < batches && !stop(); batch++) {
        const [sample, next, weight] = draw(rng, stop);
        rng = next;
        if (!sample) continue;
        const scores: number[] = [];
        for (const action of candidates) {
            if (stop()) break;
            const score = evaluate(sample, action);
            if (score === undefined) break;
            scores.push(score);
        }
        if (scores.length !== candidates.length) continue;
        for (const [index, score] of scores.entries()) totals[index]! += weight * score;
        totalWeight += weight;
        committedRng = rng;
    }
    const best = totalWeight > 0
        ? totals.map(total => total / totalWeight)
            .reduce((winner, mean, index, means) => mean > means[winner]! ? index : winner, 0)
        : 0;
    return [candidates[best]!, committedRng, false];
}
