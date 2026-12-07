import fc from 'fast-check';
import { expect, it } from 'vitest';
import { applyAction, createGame, getLegalActions, type Action, type GameState, type PlayerCount } from '../src/engine/index.js';

function positions(players: PlayerCount) {
    let state = createGame({ players, seed: 'entrées du moteur' });
    const phases = new Map<GameState<PlayerCount>['phase'], GameState<PlayerCount>>();
    while (state.turn !== null) {
        phases.set(state.phase, state);
        const player = state.turn;
        const action: Action = state.phase === 'bidding'
            ? { type: 'bid', player, bid: state.bids === 0 ? 'petite' : 'pass' }
            : getLegalActions(state, player)[0]!;
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(result.error);
        state = result.state;
    }
    phases.set(state.phase, state);
    return phases;
}

const malformedField = fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.constant({}));
const unknownCard = fc.string().map(value => `inconnue:${value}`);
const malformedCards = fc.oneof(fc.string(), malformedField, fc.array(unknownCard, { minLength: 1 }), fc.constant(Array(6) as unknown[]));

it.each([3, 4, 5] as const)('Rejette les actions mal formées dans chaque phase à %i joueurs sans modifier l’état', players => {
    const phases = positions(players);
    expect([...phases.keys()]).toEqual(players === 5
        ? ['bidding', 'call', 'discard', 'slam', 'playing', 'completed']
        : ['bidding', 'discard', 'slam', 'playing', 'completed']);
    for (const [phase, state] of phases) {
        const player = state.turn ?? 0;
        const badActions = fc.oneof(
            fc.anything(),
            fc.constant({ type: 'inconnu', player }),
            fc.constant({ player }),
            fc.constant({ type: 'bid' }),
            fc.constant({ type: 'discard', player, cards: 'ABCDEF' }),
            fc.constant({ type: 'discard', player }),
            fc.record({ type: fc.constant('discard'), player: fc.constant(player), cards: malformedCards }),
            fc.record({ type: fc.constant('handful'), player: fc.constant(player), cards: malformedCards }),
            fc.record({ type: fc.constantFrom('play', 'call'), player: fc.constant(player), card: fc.oneof(malformedField, unknownCard) }),
            fc.record({ type: fc.constant('bid'), player: fc.constant(player), bid: fc.oneof(malformedField, unknownCard) }),
            fc.record({ type: fc.constant('bid'), player: fc.constantFrom(-1, .5, players, '0', NaN), bid: fc.constant('pass') }),
            fc.record({ type: fc.constant('slam'), player: fc.constant(player), announce: fc.oneof(fc.string(), fc.integer()) })
        );
        const snapshot = JSON.stringify(state);
        fc.assert(fc.property(badActions, action => {
            expect(applyAction(state, action), phase).toEqual({ ok: false, error: 'Action illégale' });
            expect(JSON.stringify(state), phase).toBe(snapshot);
        }), { numRuns: 100, seed: 414 });
    }
});
