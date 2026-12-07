import { createBidSampler } from './bid-inference.js';
import { chooseConfirmedHeuristic } from './confirmed.js';
import { endgameHandLimit, searchEndgame } from './endgame.js';
import { expertPolicy } from './expert.js';
import { searchInformationSets } from './ismcts.js';
import { withoutDiagnostics, type DiagnosticChoose } from './policy.js';
import { searchStop } from './search.js';

export const masterPolicy: DiagnosticChoose = (view, memory, budget) => {
    if (view.phase !== 'playing') return expertPolicy(view, memory, budget);

    const [fallback, rng] = chooseConfirmedHeuristic(view, memory);
    const actions = [fallback, ...view.legalActions.filter(action => action.type !== 'finish' && action !== fallback)];
    if (actions.length === 1) return [fallback, rng, false];

    const stop = searchStop(budget);
    if (!stop()) {
        const draw = createBidSampler(view);
        const result = view.hand.length <= endgameHandLimit[view.players]
            ? searchEndgame(actions, rng, draw, stop, budget ? Infinity : 4)
            : searchInformationSets(actions, rng, draw, stop, budget ? Infinity : 32);
        if (result) return [...result, false];
    }
    return expertPolicy(view, rng, budget);
};

export const chooseMaster = withoutDiagnostics(masterPolicy);
