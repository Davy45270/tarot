import { expect, it } from 'vitest';
import { isTrump, rankOf } from '../../src/engine/cards.js';
import { createGame, getPlayerView, replay } from '../../src/engine/index.js';
import { example } from '../../src/ui/game/controller.js';
import { countTrumps } from '../../src/ui/game/trumps.js';

it('T07 compte les atouts publics à chaque pli et au cours du pli sur une donne complète rejouée', () => {
    const complete = example('score')!;
    let state = createGame({ players: 4, seed: complete.state.seed, rounds: 1 });
    for (const action of complete.actions) {
        state = replay(state, [action]);
        if (state.phase !== 'playing' && state.phase !== 'completed') continue;
        const played = [...state.tricks.flatMap(trick => trick.plays), ...state.currentTrick].flatMap(({ card }) =>
            isTrump(card) ? [rankOf(card)] : []).sort((left, right) => left - right);
        for (const seat of [0, 1, 2, 3] as const) {
            const remaining = state.hands.filter((_, player) => player !== seat).flat().filter(isTrump).length
                + state.dog.filter(isTrump).length;
            expect(countTrumps(getPlayerView(state, seat))).toEqual({ played, remaining });
        }
    }
    expect(state.tricks).toHaveLength(18);
    expect(state.phase).toBe('completed');
});
