// Politique figée de la V0.2. Les fonctions heuristiques appelées restent inchangées.
import { discard, handValue, play } from '../../src/ai/heuristic.js';
import type { Choose } from '../../src/ai/policy.js';
import { multipliers, type Contract } from '../../src/engine/bidding.js';
import type { Action } from '../../src/engine/index.js';
import { seedToState } from '../../src/engine/rng.js';

const contracts = Object.keys(multipliers) as Contract[];
const bidThresholds = [24, 31, 47, 60];

export const chooseAmateurV02: Choose = (view, memory = seedToState(JSON.stringify(['heuristique', view.player, view.attempt]))) => {
    if (view.discardOptions) return [discard(view), memory];
    const first = view.legalActions[0];
    if (!first) throw new RangeError('Aucune action légale');
    if (first.type === 'bid') {
        const strength = handValue(view.hand);
        let chosen: Action = first;
        for (const action of view.legalActions) {
            if (action.type === 'bid' && action.bid !== 'pass'
                && strength >= bidThresholds[contracts.indexOf(action.bid)]!) chosen = action;
        }
        return [chosen, memory];
    }
    if (view.phase === 'slam') return [view.legalActions.find(action => action.type === 'slam' && !action.announce)!, memory];
    const handful = view.legalActions.reduce<Extract<Action, { type: 'handful' }> | undefined>((best, action) =>
        action.type === 'handful' && (!best || action.cards.length > best.cards.length) ? action : best, undefined);
    if (handful) return [handful, memory];
    const action = play(view, view.legalActions.filter(action => action.type === 'play'));
    return [action, memory];
};
