import { expect, it } from 'vitest';
import { aiLevels, availableAiLevels, isAiLevel } from '../src/ai/levels.js';
import { chooseConfirmed, chooseConfirmedHeuristic } from '../src/ai/confirmed.js';
import { chooseMaster } from '../src/ai/master.js';
import { chooseExpert } from '../src/ai/expert.js';
import { readKnowledge } from '../src/ai/knowledge.js';
import { applyAction, createGame, getPlayerView, type Action, type Card, type GameState } from '../src/engine/index.js';
import { seedToState } from '../src/engine/rng.js';
import { type PlayerCount } from '../src/engine/variants.js';

function position<Players extends PlayerCount>(players: Players, hands: Card[][], taker: GameState<Players>['taker'],
    turn: GameState<Players>['turn'], extra: Partial<GameState<Players>> = {}): GameState<Players> {
    const initial = createGame({ players, seed: 'jeu confirmé' });
    const journal = [...initial.journal];
    journal[journal.findLastIndex(event => event.type === 'CardsDealt')] = { type: 'CardsDealt', hands, dog: initial.dog };
    return { ...initial, hands, taker, turn, journal, phase: 'playing', contract: 'garde-sans', ...extra };
}

function apply<Players extends PlayerCount>(state: GameState<Players>, action: Action) {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    return result.state;
}

function play<Players extends PlayerCount>(state: GameState<Players>, card: Card) {
    return apply(state, { type: 'play', player: state.turn!, card });
}

function decide<Players extends PlayerCount>(state: GameState<Players>, expected: Card) {
    const view = getPlayerView(state, state.turn!);
    const [action] = chooseConfirmed(view);
    expect(action).toEqual({ type: 'play', player: view.player, card: expected });
    return apply(state, action);
}

it('T01 Enregistre les cinq niveaux, leurs budgets et les fabriques disponibles', () => {
    expect(Object.values(aiLevels).map(({ label, budgetMs }) => [label, budgetMs])).toEqual([
        ['Débutant', 20], ['Amateur', 50], ['Confirmé', 150], ['Expert', 500], ['Maître', 1500]
    ]);
    expect(availableAiLevels.map(({ id }) => id)).toEqual(['debutant', 'amateur', 'confirme', 'expert', 'maitre']);
    expect(aiLevels.confirme.create()).toBe(chooseConfirmed);
    expect(aiLevels.expert.create()).toBe(chooseExpert);
    expect(isAiLevel('expert')).toBe(true);
    expect(isAiLevel('maitre')).toBe(true);
    expect(aiLevels.maitre.create()).toBe(chooseMaster);
});

it('T05 Déduit une coupe et une défausse du pli public puis évite de mener le roi exposé', () => {
    let state = position(4, [
        ['coeur:1', 'coeur:14', 'pique:14', 'trefle:14'], ['atout:3', 'atout:4', 'pique:2', 'trefle:2'],
        ['carreau:2', 'pique:3', 'carreau:3', 'trefle:3'], ['atout:8', 'atout:9', 'pique:4', 'trefle:1']
    ], 0, 0);
    for (const card of ['coeur:1', 'atout:3', 'carreau:2', 'atout:8',
        'trefle:1', 'trefle:14', 'trefle:2', 'trefle:3'] as const) state = play(state, card);
    const view = getPlayerView(state, 0);
    expect(readKnowledge(view).voids[1]).toEqual(new Set(['coeur']));
    expect(readKnowledge(view).voids[2]).toEqual(new Set(['coeur', 'atout']));
    decide(state, 'pique:14');
});

it('T06 Chasse le Petit en défense avec des atouts maîtres', () => {
    let state = position(4, [
        ['atout:21', 'atout:20', 'atout:19', 'atout:5', 'atout:4', 'atout:7', 'coeur:14'],
        ['atout:1', 'atout:2', 'coeur:3', 'pique:2', 'trefle:3', 'trefle:4', 'trefle:7'],
        ['atout:3', 'pique:3', 'pique:4', 'pique:5', 'trefle:5', 'trefle:6', 'trefle:8'],
        ['atout:6', 'carreau:2', 'carreau:3', 'carreau:4', 'carreau:5', 'carreau:6', 'carreau:7']
    ], 1, 0);
    state = decide(state, 'atout:21');
    for (const card of ['atout:2', 'atout:3', 'atout:6'] as const) state = play(state, card);
    state = decide(state, 'atout:20');
    for (const card of ['atout:1', 'pique:3', 'carreau:2'] as const) state = play(state, card);
    expect(state.tricks.at(-1)!.winner).toBe(0);
    expect(state.tricks.at(-1)!.plays).toContainEqual({ player: 1, card: 'atout:1' });
});

it('T06 Sauve le Petit court du preneur en prenant le pli en dernière position', () => {
    let state = position(4, [
        ['atout:1', 'atout:6', 'pique:14'], ['coeur:14', 'atout:8', 'pique:2'],
        ['coeur:1', 'atout:12', 'pique:3'], ['coeur:2', 'atout:21', 'pique:4']
    ], 0, 1);
    for (const card of ['coeur:14', 'coeur:1', 'coeur:2'] as const) state = play(state, card);
    state = decide(state, 'atout:1');
    expect(state.tricks.at(-1)!.winner).toBe(0);
});

it('T07 À cinq, épargne le pli du partenaire révélé et y charge un roi', () => {
    let state = position(5, [
        ['atout:21', 'excuse', 'pique:1', 'trefle:14'], ['pique:14', 'atout:19', 'coeur:14', 'carreau:14'],
        ['pique:2', 'atout:2', 'coeur:1', 'carreau:1'], ['pique:3', 'atout:3', 'coeur:2', 'carreau:2'],
        ['pique:4', 'atout:4', 'coeur:3', 'carreau:3']
    ], 0, 1, { partner: 1, calledCard: 'pique:14' });
    expect(readKnowledge(getPlayerView(state, 0)).relation(1)).toBe('unknown');
    for (const card of ['pique:14', 'pique:2', 'pique:3', 'pique:4', 'pique:1'] as const) state = play(state, card);
    expect(readKnowledge(getPlayerView(state, 0)).relation(1)).toBe('ally');
    for (const card of ['atout:19', 'atout:2', 'atout:3', 'atout:4'] as const) state = play(state, card);
    state = decide(state, 'excuse');
    expect(state.tricks.at(-1)!.winner).toBe(1);

    state = position(5, [
        ['pique:1', 'trefle:14', 'trefle:1'], ['pique:14', 'coeur:14', 'carreau:14'],
        ['pique:2', 'coeur:1', 'carreau:1'], ['pique:3', 'coeur:2', 'carreau:2'],
        ['pique:4', 'coeur:3', 'carreau:3']
    ], 0, 1, { partner: 1, calledCard: 'pique:14' });
    for (const card of ['pique:14', 'pique:2', 'pique:3', 'pique:4', 'pique:1',
        'coeur:14', 'coeur:1', 'coeur:2', 'coeur:3'] as const) state = play(state, card);
    state = decide(state, 'trefle:14');
    expect(state.tricks.at(-1)!.winner).toBe(1);
});

it('T07 À quatre, charge un pli remporté par un autre défenseur', () => {
    let state = position(4, [
        ['pique:1', 'pique:14'], ['coeur:14', 'carreau:1'], ['coeur:1', 'carreau:2'], ['coeur:2', 'carreau:3']
    ], 2, 1);
    for (const card of ['coeur:14', 'coeur:1', 'coeur:2'] as const) state = play(state, card);
    state = decide(state, 'pique:14');
    expect(state.tricks.at(-1)!.winner).toBe(1);
});

it('Abandonne une série incomplète et conserve le choix et la mémoire heuristiques', () => {
    let state = createGame({ players: 4, seed: 'recherche-20' });
    for (let index = 0; index < 4; index++) {
        state = apply(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : 'garde-sans' });
    }
    state = apply(state, { type: 'slam', player: state.turn!, announce: false });
    while (state.tricks.length < 10 || state.currentTrick.length < 1) {
        state = apply(state, chooseConfirmedHeuristic(getPlayerView(state, state.turn!))[0]);
    }

    const view = getPlayerView(state, state.turn!);
    const memory = seedToState('horizon-1');
    const fallback = chooseConfirmedHeuristic(view, memory);
    const [action, next] = chooseConfirmed(view, memory);
    expect(view.legalActions).toContainEqual(action);
    expect(next).not.toEqual(memory);

    let ticks = 0;
    expect(chooseConfirmed(view, memory, { deadline: 5, now: () => ticks++ })).toEqual(fallback);
    expect(ticks - 1).toBeLessThanOrEqual(5);
});

it.each([
    { camp: 'défense', seed: 'fin-confirmé-6', tricks: 21, best: 'atout:1', petitAuBout: 0 },
    { camp: 'attaque', seed: 'fin-confirmé-10', tricks: 22, best: 'atout:18', petitAuBout: 80 }
])('En $camp, compare les scores finaux avec le Petit au bout', ({ seed, tricks, best, petitAuBout }) => {
    let state = createGame({ players: 3, seed });
    for (let index = 0; index < 3; index++) {
        state = apply(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : 'garde-sans' });
    }
    state = apply(state, { type: 'slam', player: state.turn!, announce: false });
    while (state.tricks.length < tricks) {
        state = apply(state, chooseConfirmedHeuristic(getPlayerView(state, state.turn!))[0]);
    }

    const player = state.turn!;
    const view = getPlayerView(state, player);
    const memory = seedToState('fin de donne');
    const [fallback] = chooseConfirmedHeuristic(view, memory);
    const [action, next] = chooseConfirmed(view, memory);
    expect(action).toMatchObject({ type: 'play', card: best });
    expect(next).not.toEqual(memory);

    function finish(first: Action) {
        let end = apply(state, first);
        while (end.turn !== null) end = apply(end, chooseConfirmedHeuristic(getPlayerView(end, end.turn))[0]);
        return end.lastScore!;
    }
    const result = finish(action);
    const alternative = finish(fallback);
    expect(result.won).toBe(alternative.won);
    expect(result.bouts).toBe(alternative.bouts);
    expect(result.petitAuBout).toBe(petitAuBout);
    expect(alternative.petitAuBout).toBe(80 - petitAuBout);
    expect(result.scores[player]!).toBeGreaterThan(alternative.scores[player]!);
});
