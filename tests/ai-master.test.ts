import { expect, it } from 'vitest';
import { searchEndgame } from '../src/ai/endgame.js';
import { chooseExpert } from '../src/ai/expert.js';
import { searchInformationSets } from '../src/ai/ismcts.js';
import { aiLevels } from '../src/ai/levels.js';
import { chooseMaster } from '../src/ai/master.js';
import { decisionDeadline } from '../src/ai/workers/budget.js';
import { AiClient } from '../src/ai/workers/client.js';
import { createAiHost, decide } from '../src/ai/workers/host.js';
import { applyAction, createGame, getLegalActions, getPlayerView, type Action, type GameState } from '../src/engine/index.js';
import { randomInt, seedToState } from '../src/engine/rng.js';
import type { PlayerCount } from '../src/engine/variants.js';
import { TestAiWorker } from './fixtures/ai-worker.js';

type Position = GameState<PlayerCount>;

function advance(state: Position, action: Action): Position {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    return result.state;
}

function plays(state: Position) {
    return getLegalActions(state, state.turn!).filter(action => action.type === 'play');
}

function position(players: PlayerCount, seed: string, remaining: number): Position {
    let state: Position = createGame({ players, seed });
    for (let bid = 0; bid < players; bid++) {
        state = advance(state, { type: 'bid', player: state.turn!, bid: bid === 0 ? 'garde-sans' : 'pass' });
    }
    if (state.phase === 'call') state = advance(state, getLegalActions(state, state.turn!)[0]!);
    state = advance(state, { type: 'slam', player: state.turn!, announce: false });
    let rng = seedToState(seed);
    while (state.turn !== null) {
        const choices = plays(state);
        if (state.hands[state.turn]!.length <= remaining && choices.length > 1) return state;
        const [index, next] = randomInt(choices.length, rng);
        rng = next;
        state = advance(state, choices[index]!);
    }
    throw new Error(`Position sans choix pour ${seed}`);
}

function bruteForce(state: Position, root: Action['player']): number {
    // Référence indépendante : règles du moteur, aucun cache ni élagage.
    const { taker, partner } = state;
    const rootAttacks = root === taker || root === partner;
    if (state.lastScore) return rootAttacks ? state.lastScore.total : -state.lastScore.total;
    const turnAttacks = state.turn === taker || state.turn === partner;
    const values = plays(state).map(action => bruteForce(advance(state, action), root));
    return turnAttacks === rootAttacks ? Math.max(...values) : Math.min(...values);
}

it.each([
    { players: 3, positions: [[5, 68], [4, 1], [4, 5], [4, 7], [4, 11], [4, 12], [3, 1], [3, 6], [3, 8], [3, 9]] },
    { players: 4, positions: [[4, 54], [4, 61], [3, 0], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6], [3, 8], [3, 9]] },
    { players: 5, positions: [2, 4, 8, 10, 12, 13, 16, 19, 20, 21].map(index => [3, index] as const) }
] as const)('T09 Atteint la valeur optimale sur dix fins de donne à $players joueurs', ({ players, positions }) => {
    for (const [limit, index] of positions) {
        const state = position(players, `fin de donne ${players}-${index}`, limit);
        const view = getPlayerView(state, state.turn!);
        const memory = seedToState('fin de donne connue');
        const sampledMemory = seedToState('distribution connue');
        // La vue publique fournit les actions ; la distribution complète est injectée pour K = 1.
        const decision = searchEndgame(view.legalActions, memory, () => [state, sampledMemory, 1], () => false, 1);
        expect(decision?.[1]).toEqual(sampledMemory);
        expect(view.legalActions).toContainEqual(decision?.[0]);
        expect(bruteForce(advance(state, decision![0]), view.player), state.seed)
            .toBe(bruteForce(state, view.player));
    }
});

const timingPosition = (remaining: number) => position(4, remaining === 4 ? 'fin de donne 4-54' : 'cadence maître', remaining);

it.each([[18, 1], [18, 2], [4, 1], [4, 2]] as const)(
    'T03 Respecte une échéance à %i cartes, sur une horloge de vitesse %i', (remaining, speed) => {
        const state = timingPosition(remaining);
        const view = getPlayerView(state, state.turn!);
        const memory = seedToState('cadence');
        const deadline = aiLevels.maitre.budgetMs;
        let ticks = 0;
        const [action, next] = chooseMaster(view, memory, { deadline, now: () => (ticks += speed / 10) });
        expect(view.legalActions).toContainEqual(action);
        expect(next).not.toEqual(memory);
        expect(ticks).toBeGreaterThanOrEqual(deadline * 0.95);
        expect(ticks).toBeLessThanOrEqual(deadline * 1.1);
    });

it.each([18, 4])('T03 Respecte une échéance réelle de 200 ms à %i cartes', remaining => {
    const state = timingPosition(remaining);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('cadence');
    const start = performance.now();
    const [action, next] = chooseMaster(view, memory, { deadline: start + 200, now: () => performance.now() });
    expect(performance.now() - start).toBeLessThanOrEqual(220);
    expect(view.legalActions).toContainEqual(action);
    expect(next).not.toEqual(memory);
});

it.each([18, 4])('T03 Reprend Expert sans itération terminée à %i cartes', remaining => {
    const state = timingPosition(remaining);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('repli');
    const expired = { deadline: 0, now: () => 0 };
    expect(chooseMaster(view, memory, expired)).toEqual(chooseExpert(view, memory, expired));
});

it('T11 Exécute Maître dans le Worker et applique Confirmé en repli', async () => {
    const state = position(4, 'cadence maître', 18);
    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('transport maître');
    const input = { level: 'maitre', view, memory } as const;
    const clock = () => {
        let ticks = 0;
        return () => ticks++;
    };
    const worker = new TestAiWorker();
    const withWorker = new AiClient(() => worker, clock(), {});
    const withoutWorker = new AiClient(() => undefined, clock(), {});
    const pending = withWorker.request(input, () => true);
    expect(worker.requests[0]).toMatchObject({ ...input, deadline: 1500 });
    createAiHost(reply => worker.onmessage?.(new MessageEvent('message', { data: reply })), clock())(worker.requests[0]!);
    const decision = await pending;
    expect(decision?.[1]).not.toEqual(memory);
    expect(worker.terminated).toBe(true);
    const now = clock();
    decisionDeadline('maitre', now);
    const deadline = decisionDeadline('confirme', now);
    const confirmed = decide({ ...worker.requests[0]!, level: 'confirme', deadline }, now);
    await expect(withoutWorker.request(input, () => true)).resolves.toEqual(confirmed);
});

it('T09 Répartit les visites entre les cartes légales avec UCB1', () => {
    const state = position(4, 'arbre maître 2', 5);
    const memory = seedToState('arbre');
    const actions = plays(state);
    const decision = searchInformationSets(actions, memory, () => [state, memory, 1], () => false, 16);
    expect(decision?.[0]).toEqual({ type: 'play', player: state.turn, card: 'pique:11' });
});
