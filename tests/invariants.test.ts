import fc from 'fast-check';
import { expect, it } from 'vitest';
import { chooseRandomAction, createRandomAi } from '../src/ai/random.js';
import { deck, halfPoints } from '../src/engine/cards.js';
import { applyAction, calculateScore, createGame, getPlayerView, replay, type Action, type Card } from '../src/engine/index.js';
import { seats } from '../src/engine/variants.js';
import { illegalProbe } from '../simulator/simulate.js';

function inspect(cards: readonly Card[]): void {
    expect(cards).toHaveLength(78);
    expect(new Set(cards)).toEqual(new Set(deck));
    expect(cards.reduce((sum, card) => sum + halfPoints(card), 0)).toBe(182);
}

it('conserve cartes, points et état pour des graines arbitraires', () => {
    fc.assert(fc.property(fc.string(), fc.constantFrom(...seats), (seed, dealer) => {
        const initial = createGame({ players: 4, dealer, seed });
        const ai = seats.map(player => createRandomAi(seed, player));
        let state = initial;
        let probes = createRandomAi(seed, dealer);
        const actions: Action[] = [];
        while (state.turn !== null) {
            const player = state.turn;
            const view = getPlayerView(state, player);
            const [action, next] = chooseRandomAction(view, ai[player]!);
            ai[player] = next;
            const [illegal, probeNext] = illegalProbe(view, probes);
            probes = probeNext;
            const snapshot = JSON.stringify(state);
            expect(applyAction(state, illegal).ok).toBe(false);
            expect(JSON.stringify(state)).toBe(snapshot);
            const result = applyAction(state, action!);
            if (!result.ok) throw new Error(result.error);
            expect(JSON.stringify(state)).toBe(snapshot);
            actions.push(action!);
            state = result.state;
        }
        for (const event of state.journal) {
            if (event.type === 'CardsDealt') inspect([...event.hands.flat(), ...event.dog]);
        }
        inspect([...state.tricks.flatMap(trick => trick.plays.map(play => play.card)), ...state.dog, ...state.discard]);
        const score = calculateScore(state)!;
        expect(score.takerHalfPoints + score.defenseHalfPoints).toBe(182);
        expect(score.scores.reduce((sum, points) => sum + points, 0)).toBe(0);
        expect(replay(initial, actions)).toEqual(state);
    }), { numRuns: 50, seed: 414 });
});

it('n’a besoin que de la vue sérialisée et du PRNG de l’IA', () => {
    const initial = createGame({ players: 4, seed: 'ia' });
    const player = initial.turn!;
    const view = getPlayerView(initial, player);
    const rng = createRandomAi('ia', player);
    const snapshot = structuredClone(rng);
    const [action, next] = chooseRandomAction(structuredClone(view), rng);
    expect(view.legalActions).toContainEqual(action);
    expect(next).not.toEqual(rng);
    expect(rng).toEqual(snapshot);
    expect(chooseRandomAction(getPlayerView(initial, (player + 1) % 4 as 0 | 1 | 2 | 3), rng)).toEqual([undefined, rng]);
});
