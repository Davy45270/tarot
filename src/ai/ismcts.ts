import { applyAction, campOf, type Action } from '../engine/index.js';
import { getNonDiscardActions } from '../engine/game.js';
import type { RngState } from '../engine/rng.js';
import { chooseConfirmedHeuristic } from './confirmed.js';
import { rollout, type Position, type WeightedDraw } from './search.js';

interface Edge {
    visits: number;
    available: number;
    weight: number;
    reward: number;
    children: Map<string, Edge>;
}

function edge(): Edge {
    return { visits: 0, available: 0, weight: 0, reward: 0, children: new Map() };
}

function actionKey(action: Action): string {
    if (action.type === 'play') return `${action.player}:${action.card}`;
    return JSON.stringify(action.type === 'handful' ? [action.player, [...action.cards].sort()] : action);
}

function ucb({ visits, available, weight, reward }: Edge): number {
    return visits === 0 ? Infinity : reward / weight + Math.sqrt(2 * Math.log(available) / visits);
}

/** Les nœuds partagent un historique public, quelle que soit la distribution tirée. */
export function searchInformationSets(actions: readonly Action[], memory: RngState, draw: WeightedDraw,
    stop: () => boolean, iterations: number): [Action, RngState] | undefined {
    const root = edge();
    let rng = memory;
    let committed: RngState | undefined;

    function legalEdges(parent: Edge, legal: readonly Action[]) {
        return legal.map(action => {
            const key = actionKey(action);
            let child = parent.children.get(key);
            if (!child) {
                child = edge();
                parent.children.set(key, child);
            }
            return { action, child };
        });
    }

    function iteration(sample: Position, weight: number): boolean {
        let state = sample;
        let node = root;
        const path: { chosen: Edge; available: Edge[]; attack: boolean }[] = [];
        while (!stop() && state.turn !== null) {
            const legal = getNonDiscardActions(state, state.turn).filter(action => action.type !== 'finish');
            const legalKeys = node === root ? new Set(legal.map(actionKey)) : undefined;
            const available = legalEdges(node, legalKeys ? actions.filter(action => legalKeys.has(actionKey(action))) : legal);
            if (!available.length) return false;
            const selected = available.reduce((best, entry) => ucb(entry.child) > ucb(best.child) ? entry : best);
            node = selected.child;
            path.push({ chosen: node, available: available.map(entry => entry.child),
                attack: campOf(sample, selected.action.player) === 'attack' });

            let score: number | undefined;
            if (node.visits === 0) {
                score = rollout(state, selected.action, chooseConfirmedHeuristic, stop, next => next.lastScore?.total);
            } else {
                const result = applyAction(state, selected.action);
                if (!result.ok) return false;
                score = result.state.lastScore?.total;
                state = result.state;
                if (score === undefined) continue;
            }
            if (score === undefined || stop()) return false;
            // Une normalisation bornée garde les écarts de score usuels visibles pour UCB1.
            const attackReward = 0.5 + Math.atan(score / 120) / Math.PI;
            for (const step of path) {
                for (const child of step.available) child.available++;
                step.chosen.visits++;
                step.chosen.weight += weight;
                step.chosen.reward += weight * (step.attack ? attackReward : 1 - attackReward);
            }
            return true;
        }
        return false;
    }

    for (let index = 0; index < iterations && !stop(); index++) {
        const [sample, next, weight] = draw(rng, stop);
        rng = next;
        if (sample && iteration(sample, weight)) committed = rng;
    }
    if (!committed) return;
    const visits = (action: Action) => root.children.get(actionKey(action))?.visits ?? 0;
    return [actions.reduce((best, action) => visits(action) > visits(best) ? action : best), committed];
}
