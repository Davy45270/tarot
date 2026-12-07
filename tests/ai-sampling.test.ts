import fc from 'fast-check';
import { expect, it } from 'vitest';
import { chooseConfirmed } from '../src/ai/confirmed.js';
import { createSampler } from '../src/ai/sampling.js';
import { deck, isTrump, suitOf } from '../src/engine/cards.js';
import { applyAction, createGame, getPlayerView, type Action, type GameState } from '../src/engine/index.js';
import { randomInt, seedToState } from '../src/engine/rng.js';
import type { PlayerId, PlayerCount } from '../src/engine/variants.js';

function advance(state: GameState<PlayerCount>, action: Action) {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    return result.state;
}

function position(players: PlayerCount, seed: string, takeDog: boolean, plays: number, legacy = false) {
    let state: GameState<PlayerCount> = createGame({ players, seed, rulesVersion: legacy ? '0.3' : '0.4' });
    let rng = seedToState(seed);
    for (let index = 0; index < players; index++) {
        state = advance(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : takeDog ? 'garde' : 'garde-sans' });
    }
    while (state.phase !== 'playing') state = advance(state, chooseConfirmed(getPlayerView(state, state.turn!))[0]);
    for (let index = 0; index < plays && state.turn !== null; index++) {
        const view = getPlayerView(state, state.turn);
        const shown = view.legalActions.find(action => action.type === 'handful');
        if (shown) state = advance(state, shown);
        const actions = view.legalActions.filter(action => action.type === 'play');
        const [draw, next] = randomInt(actions.length, rng);
        rng = next;
        state = advance(state, actions[draw]!);
    }
    return state;
}

function checkSample(state: GameState<PlayerCount>, viewer: PlayerId, seed: string) {
    const view = getPlayerView(state, viewer);
    const played = [...state.tricks.flatMap(trick => trick.plays), ...state.currentTrick];
    const sampleView = createSampler(view);
    let rng = seedToState(seed);
    let samples = 0;
    for (let draw = 0; draw < 4; draw++) {
        const [sample, next] = sampleView(rng);
        rng = next;
        if (!sample) continue;
        samples++;
        const cards = [...sample.hands.flat(), ...sample.dog, ...sample.discard, ...played.map(play => play.card)];
        expect(cards).toHaveLength(deck.length);
        expect(new Set(cards)).toEqual(new Set(deck));
        expect(sample.rulesVersion).toBe(state.rulesVersion);
        expect(sample.hands.map(hand => hand.length)).toEqual(state.hands.map(hand => hand.length));
        expect(sample.hands[viewer]).toEqual(view.hand);
        expect(sample.currentTrick).toEqual(state.currentTrick);
        expect(sample.tricks).toEqual(state.tricks);
        expect(sample.handfuls).toEqual(state.handfuls);
        expect(sample.dog).toHaveLength(state.dog.length);
        expect(sample.discard.filter(isTrump)).toEqual(state.discard.filter(isTrump));
        if (viewer === state.taker) expect(new Set(sample.discard)).toEqual(new Set(state.discard));

        const shownDog = view.journal.find(event => event.type === 'DogRevealed')?.cards ?? [];
        for (const card of shownDog) {
            expect([...sample.hands[state.taker!]!, ...sample.discard,
                ...played.filter(play => play.player === state.taker).map(play => play.card)]).toContain(card);
        }
        // Vérification indépendante de l'inférence de Confirmé.
        for (const trick of [...state.tricks.map(trick => trick.plays), state.currentTrick]) {
            const lead = trick.find(play => play.card !== 'excuse');
            if (!lead) continue;
            for (const { player, card } of trick) {
                if (card === 'excuse' || suitOf(card) === suitOf(lead.card)) continue;
                expect(sample.hands[player]!.some(card => suitOf(card) === suitOf(lead.card))).toBe(false);
                if (!isTrump(card)) expect(sample.hands[player]!.some(isTrump)).toBe(false);
            }
        }
        for (const { player, cards } of state.handfuls) {
            const visible = [...sample.hands[player]!, ...played.filter(play => play.player === player).map(play => play.card),
                ...(player === state.taker ? sample.discard : [])];
            for (const card of cards) expect(visible).toContain(card);
        }
    }
    expect(samples).toBeGreaterThan(0);
}

it.each([3, 4, 5] as const)('T08 Échantillonne des mondes compatibles à %i joueurs', players => {
    fc.assert(fc.property(fc.string(), fc.integer({ min: 0, max: 71 }), fc.nat(players - 1), (seed, plays, viewer) => {
        for (const takeDog of [false, true]) checkSample(position(players, seed, takeDog, plays), viewer as PlayerId, seed);
    }), { seed: 414, numRuns: 12 });
});

it('T08 Respecte la version de règles des anciennes sauvegardes', () => {
    checkSample(position(4, 'ancienne sauvegarde', true, 44, true), 1, 'ancienne sauvegarde');
});

it('T08 Le chien masqué est tiré dans la réserve et peut varier à vue égale', () => {
    const state = position(5, 'chien masqué', false, 0);
    const viewer = state.turn!;
    const sample = createSampler(getPlayerView(state, viewer));
    const dogs = new Set<string>();
    for (let draw = 0; draw < 8; draw++) {
        const [world] = sample(seedToState(String(draw)));
        expect(world).toBeDefined();
        expect(world!.dog).toHaveLength(3);
        expect(world!.hands.flat().some(card => world!.dog.includes(card))).toBe(false);
        dogs.add([...world!.dog].sort().join(','));
    }
    expect(dogs.size).toBeGreaterThan(1);
});
