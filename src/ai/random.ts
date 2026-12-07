import type { PlayerCount } from '../engine/variants.js';
import type { Choose } from './policy.js';
import type { Action, PlayerView } from '../engine/index.js';
import { discardAt } from '../engine/discard.js';
import { randomInt, seedToState, type RngState } from '../engine/rng.js';

export function createRandomAi(seed: string, player: PlayerView<PlayerCount>['player']): RngState {
    return seedToState(JSON.stringify(['ia', seed, player]));
}

export function chooseRandomAction(view: PlayerView<PlayerCount>, rng: RngState): [Action | undefined, RngState] {
    const actions = view.legalActions.filter(action => action.type !== 'finish');
    if (view.discardOptions?.count) {
        const [index, next] = randomInt(view.discardOptions.count, rng);
        return [{ type: 'discard', player: view.player, cards: discardAt(view.discardOptions, index) }, next];
    }
    if (!actions.length) return [undefined, rng];
    const [index, next] = randomInt(actions.length, rng);
    return [actions[index], next];
}

/** Interface commune des politiques. */
export const chooseRandom: Choose = (view, rng = createRandomAi('random', view.player)) => {
    const [action, next] = chooseRandomAction(view, rng);
    if (!action) throw new RangeError('Aucune action légale');
    return [action, next];
};
