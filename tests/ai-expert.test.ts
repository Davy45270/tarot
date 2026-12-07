import { performance } from 'node:perf_hooks';
import { expect, it, vi } from 'vitest';
import { chooseConfirmedHeuristic } from '../src/ai/confirmed.js';
import * as bidInference from '../src/ai/bid-inference.js';
import { chooseExpert } from '../src/ai/expert.js';
import { aiLevels } from '../src/ai/levels.js';
import { createAiHost } from '../src/ai/workers/host.js';
import { createSampler } from '../src/ai/sampling.js';
import { applyAction, createGame, getPlayerView, type Action, type GameState } from '../src/engine/index.js';
import { isTrump } from '../src/engine/cards.js';
import { seedToState } from '../src/engine/rng.js';
import { nextSeat, type PlayerCount } from '../src/engine/variants.js';

function advance<Players extends PlayerCount>(state: GameState<Players>, action: Action) {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    return result.state;
}

function position(seed: string, tricks = 0) {
    let state = createGame({ players: 4, seed });
    for (let index = 0; index < 4; index++) {
        state = advance(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : 'garde-sans' });
    }
    state = advance(state, { type: 'slam', player: state.turn!, announce: false });
    while (state.tricks.length < tricks) {
        state = advance(state, chooseConfirmedHeuristic(getPlayerView(state, state.turn!))[0]);
    }
    return state;
}

function score(initial: GameState<PlayerCount>, action: Action): number {
    let state = advance(initial, action);
    while (state.turn !== null) state = advance(state, chooseConfirmedHeuristic(getPlayerView(state, state.turn))[0]);
    return state.lastScore!.scores[action.player]!;
}

it('T08 Retient la meilleure moyenne pondérée des déroulés complets', () => {
    const state = position('recherche-20', 16);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('départage-0');
    const draw = bidInference.createBidSampler(view);
    const actions = view.legalActions;
    expect(actions).toHaveLength(2);
    const totals = [0, 0];
    let last = memory;
    let rng = memory;
    for (let index = 0; index < 4; index++) {
        const [sample, next, weight] = draw(rng);
        rng = next;
        if (!sample) continue;
        last = next;
        for (const [index, action] of actions.entries()) totals[index]! += weight * score(sample, action);
    }
    const best = actions[totals[0]! > totals[1]! ? 0 : 1]!;
    expect(totals[0]).not.toBe(totals[1]);
    expect(best).not.toEqual(chooseConfirmedHeuristic(view, memory)[0]);
    expect(chooseExpert(view, memory)).toEqual([best, last]);
});

it('T08 Une garde publique augmente le nombre d’atouts attribués au preneur sur 500 tirages', () => {
    let state = createGame({ players: 4, seed: 'enchères et atouts' });
    for (let index = 0; index < 4; index++) {
        state = advance(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : 'garde' });
    }
    while (state.phase !== 'playing') {
        state = advance(state, chooseConfirmedHeuristic(getPlayerView(state, state.turn!))[0]);
    }
    const view = getPlayerView(state, nextSeat(state.taker!, state.players));
    const uniform = createSampler(view);
    const preferred = bidInference.createBidSampler(view);
    const seed = seedToState('inférence sur la garde');
    function average(draw: (rng: typeof seed) => readonly [GameState<PlayerCount> | undefined, typeof seed, number]) {
        let rng = seed;
        let weightedTrumps = 0;
        let weights = 0;
        let weightedSquares = 0;
        let squaredWeights = 0;
        let accepted = 0;
        for (let attempt = 0; accepted < 500 && attempt < 2000; attempt++) {
            const [sample, next, weight] = draw(rng);
            rng = next;
            if (!sample) continue;
            accepted++;
            const dealt = sample.journal[1];
            if (dealt?.type !== 'CardsDealt') throw new Error('Distribution absente du tirage');
            const trumps = dealt.hands[state.taker!]!.filter(isTrump).length;
            weightedTrumps += weight * trumps;
            weightedSquares += weight * trumps ** 2;
            weights += weight;
            squaredWeights += weight ** 2;
        }
        expect(accepted).toBe(500);
        const mean = weightedTrumps / weights;
        const variance = weightedSquares / weights - mean ** 2;
        const effectiveCount = weights ** 2 / squaredWeights;
        expect(effectiveCount).toBeGreaterThan(250);
        return { mean, errorVariance: variance / effectiveCount };
    }
    const baseline = average(rng => [...uniform(rng), 1]);
    const inferred = average(preferred);
    expect(inferred.mean - baseline.mean).toBeGreaterThan(2 * Math.sqrt(baseline.errorVariance + inferred.errorVariance));
});

it.each([1, 2])('T03 Tient le budget de 500 ms avec une horloge de vitesse %i', speed => {
    const state = position('recherche-16', 16);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('cadence');
    let ticks = 0;
    const now = () => {
        const time = ticks;
        ticks += speed;
        return time;
    };
    const deadline = aiLevels.expert.budgetMs;
    const [action, next] = chooseExpert(view, memory, { deadline, now });
    expect(view.legalActions).toContainEqual(action);
    expect(ticks).toBeLessThanOrEqual(deadline * 1.1);
    expect(next).not.toEqual(memory);
});

it.each([0, 5])('T03 Rend la décision de Confirmé sans série complète (%i ms)', deadline => {
    const state = position('recherche-0');
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('budget insuffisant');
    let ticks = 0;
    const now = () => ticks++;
    expect(chooseExpert(view, memory, { deadline, now })).toEqual(chooseConfirmedHeuristic(view, memory));
    expect(ticks - 1).toBeLessThanOrEqual(deadline * 1.1);
});

it('T03 Tient une échéance réelle courte pendant une recherche', () => {
    const state = position('recherche-16', 16);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('budget réel');
    const now = () => performance.now();
    const budgetMs = 100;
    const started = now();
    const [action, next] = chooseExpert(view, memory, { deadline: started + budgetMs, now });
    const elapsed = now() - started;
    expect(view.legalActions).toContainEqual(action);
    expect(next).not.toEqual(memory);
    expect(elapsed).toBeLessThanOrEqual(budgetMs * 1.1);
});

it('T08 Compare des écarts légaux au choix de Confirmé quand le budget le permet', () => {
    let state = createGame({ players: 4, seed: 'écart expert' });
    const memory = seedToState('recherche d’écart');
    expect(chooseExpert(getPlayerView(state, state.turn!), memory))
        .toEqual(chooseConfirmedHeuristic(getPlayerView(state, state.turn!), memory));
    for (let index = 0; index < 4; index++) {
        state = advance(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : 'garde' });
    }
    const view = getPlayerView(state, state.turn!);
    expect(view.phase).toBe('discard');
    let ticks = 0;
    const [action, next] = chooseExpert(view, memory, { deadline: 1200, now: () => ticks++ });
    expect(action.type).toBe('discard');
    expect(applyAction(state, action).ok).toBe(true);
    expect(next).not.toEqual(memory);
});

it('T11 Le Worker exécute la recherche expert sur une position de jeu', () => {
    const state = position('recherche-16', 16);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('décision Worker');
    const deadline = aiLevels.expert.budgetMs;
    const clock = () => {
        let ticks = 0;
        return () => ticks++;
    };
    const expected = chooseExpert(view, memory, { deadline, now: clock() });
    expect(expected[1]).not.toEqual(memory);
    const replies: unknown[] = [];
    createAiHost(reply => replies.push(reply), clock())({
        id: 1, hash: 'position expert', view, level: 'expert', memory, deadline
    });
    expect(replies).toEqual([{ id: 1, hash: 'position expert', decision: expected }]);
});

it('préfère un écart qui améliore le score de la donne simulée', () => {
    let state = createGame({ players: 4, seed: 'écart expert 0' });
    for (let index = 0; index < 4; index++) {
        state = advance(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : 'garde' });
    }
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('recherche d’écart');
    const [fallback] = chooseConfirmedHeuristic(view, memory);
    const deadline = 100;
    let time = 0;
    // Tous les écarts sont joués sur la même donne. Le deuxième tirage termine la recherche.
    const sampler = vi.spyOn(bidInference, 'createBidSampler').mockReturnValue(
        vi.fn<ReturnType<typeof bidInference.createBidSampler>>(rng => {
            time = deadline;
            return [undefined, rng, 0];
        }).mockImplementationOnce(rng => [state, rng, 1])
    );
    try {
        const [action] = chooseExpert(view, memory, { deadline, now: () => time });
        expect(action.type).toBe('discard');
        expect(score(state, action)).toBeGreaterThan(score(state, fallback));
    } finally {
        sampler.mockRestore();
    }
});
