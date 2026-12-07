import type { PlayerCount } from './variants.js';
import { applyAction, type Action, type GameState } from './game.js';

export function replay<Players extends PlayerCount>(initialState: GameState<Players>, actions: readonly Action[]): GameState<Players> {
    return actions.reduce((state, action, index) => {
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(`Action ${index + 1} : ${result.error}`);
        return result.state;
    }, initialState);
}
