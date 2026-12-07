import { expect, it } from 'vitest';
import { applyAction, calculateScore, createGame, getLegalActions, getPlayerView, replay,
    type Action, type Card, type GameState } from '../src/engine/index.js';
import { nextSeat, seats, type PlayerCount } from '../src/engine/variants.js';

function step<Players extends PlayerCount>(state: GameState<Players>, action: Action): GameState<Players> {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    expect(result.state.journal.slice(state.journal.length)).toEqual(result.events);
    return result.state;
}

function hide(state: GameState, discard: boolean): void {
    for (const player of seats) {
        const view = getPlayerView(state, player);
        const serialized = JSON.stringify(view);
        expect(serialized).not.toContain(JSON.stringify(state.seed));
        expect(serialized).not.toMatch(/"(rng|seed|dog|discard|hands)"\s*:\s*\[/);
        const known = new Set<Card>(view.journal.flatMap(event => {
            if (event.type === 'CardsDealt' || event.type === 'DogRevealed') {
                return event.type === 'CardsDealt' ? event.hand : event.cards;
            }
            return [];
        }));
        const hidden = [...state.dog, ...state.hands.filter((_, seat) => seat !== player).flat()];
        if (discard) hidden.push(...state.discard.filter(card => !card.startsWith('atout:')));
        for (const card of hidden.filter(card => !known.has(card))) {
            expect(serialized).not.toContain(JSON.stringify(card));
        }
        expect(view.legalActions).toEqual(getLegalActions(state, player).filter(action => action.type !== 'discard'));
    }
}

it.each(['garde-sans', 'garde-contre', 'garde'] as const)('filtre les quatre sièges et le journal en %s', contract => {
    let state = createGame({ players: 4, seed: 'graine-confidentielle' });
    hide(state, false);
    for (let i = 0; i < 4; i++) state = step(state, { type: 'bid', player: state.turn!, bid: i ? 'pass' : contract });
    if (contract === 'garde') {
        hide(state, false);
        state = step(state, getLegalActions(state, state.turn!)[0]!);
    }
    hide(state, contract === 'garde');
    for (const player of seats) {
        const event = getPlayerView(state, player).journal.find(item => item.type === 'CardsDealt');
        const original = state.journal.find(item => item.type === 'CardsDealt')!;
        expect(event).toEqual({ type: 'CardsDealt', hand: original.hands[player] });
    }
});

it('garde visibles les atouts écartés sans révéler les autres cartes de l’écart', () => {
    let state = createGame({ players: 4, seed: 'trace-écart' });
    for (let i = 0; i < 4; i++) state = step(state, { type: 'bid', player: state.turn!, bid: i ? 'pass' : 'garde' });
    const cards: Card[] = ['atout:7', 'coeur:1', 'coeur:2', 'coeur:3', 'coeur:4', 'coeur:5'];
    const scores = state.scores;
    state = { ...state, discard: cards, phase: 'slam', journal: [
        { type: 'DiscardValidated', player: state.taker!, trumps: ['atout:7'] }
    ] };
    for (const player of seats) {
        const view = getPlayerView({ ...state, hands: seats.map(() => []) }, player);
        expect(view.journal).toEqual([{ type: 'DiscardValidated', player: state.taker, trumps: ['atout:7'] }]);
        expect(view.scores).toEqual(scores);
        for (const card of cards.slice(1)) expect(JSON.stringify(view)).not.toContain(JSON.stringify(card));
    }
});

it('rejoue deux donnes, cumule les scores et rejette une action illégale avec son rang', () => {
    const initial = createGame({ players: 4, seed: 'deux donnes', rounds: 2 });
    const snapshot = structuredClone(initial);
    const actions: Action[] = [];
    let state = initial;
    while (state.turn !== null) {
        const player = state.turn;
        const legal = getLegalActions(state, player);
        const action = state.phase === 'bidding' && state.bids === 0
            ? { type: 'bid', player, bid: 'garde-sans' } as const
            : legal[0]!;
        actions.push(action);
        state = step(state, action);
    }
    const scored = state.journal.filter(event => event.type === 'RoundScored');
    expect(scored).toHaveLength(2);
    expect(state.completed).toBe(2);
    expect(state.dealer).toBe(nextSeat(initial.dealer));
    expect(state.scores).toEqual(seats.map(player => scored.reduce((sum, event) => sum + event.score.scores[player]!, 0)));
    expect(calculateScore(state)).toEqual(scored[1]!.score);
    expect(getLegalActions(state, 0)).toEqual([]);
    expect(replay(JSON.parse(JSON.stringify(initial)) as GameState, actions)).toEqual(state);
    expect(replay(initial, [])).toEqual(initial);
    expect(() => replay(initial, [actions[0]!, actions[0]!])).toThrow('Action 2');
    expect(initial).toEqual(snapshot);
});

it('T11 Même vue quand le détenteur caché de la carte appelée change', () => {
    const initial = createGame({ players: 5, seed: 'partenaire confidentiel' });
    const card = 'pique:14';
    const players = [0, 1, 2, 3, 4] as const;
    for (const viewer of players) {
        const [owner, alternate] = players.filter(seat => seat !== viewer && seat !== 0);
        const state = {
            ...initial, phase: 'playing', turn: viewer, taker: 0, partner: owner!, calledCard: card, announced: true,
            contract: 'garde-sans', tricks: [{ winner: owner!, plays: [] }]
        } satisfies GameState<5>;
        const makeWorld = (holder: number) => {
            const hands = players.map((seat): Card[] => {
                if (seat === 0) return ['excuse', 'atout:21'];
                if (seat === owner || seat === alternate) return [holder === seat ? card : 'trefle:14', 'atout:10'];
                return ['coeur:1', 'carreau:1'];
            });
            return { ...state, hands, journal: [
                { type: 'RoundStarted', attempt: 1, dealer: 4 },
                { type: 'CardsDealt', hands, dog: [] },
                { type: 'PartnerCardCalled', player: 0, card }
            ] } satisfies GameState<5>;
        };
        const before = makeWorld(owner!);
        const view = getPlayerView(before, viewer);
        expect(view).not.toHaveProperty('partner');
        expect(view).toEqual(getPlayerView({ ...makeWorld(alternate!), partner: alternate! }, viewer));
        const played = applyAction({ ...before, turn: owner! }, { type: 'play', player: owner!, card });
        expect(played.ok).toBe(true);
        if (!played.ok) throw new Error(played.error);
        for (const player of players) expect(getPlayerView(played.state, player).partner).toBe(owner);
    }
});

it.each(['garde-sans', 'garde-contre'] as const)('T11 Appel au chien caché en %s jusqu’au score', contract => {
    let state = createGame({ players: 5, seed: 'chien caché' });
    for (let index = 0; index < 5; index++) {
        const result = applyAction(state, { type: 'bid', player: state.turn!, bid: index ? 'pass' : contract });
        if (!result.ok) throw new Error(result.error);
        state = result.state;
    }
    const card = 'pique:14';
    const replace = state.hands.findIndex(hand => hand.includes(card));
    if (replace >= 0) {
        const [first, ...rest] = state.dog;
        const dog: Card[] = [card, ...rest];
        const hands = state.hands.map((hand, seat) =>
            seat === replace ? hand.map(item => item === card ? first! : item) : hand);
        const lastDeal = state.journal.findLastIndex(event => event.type === 'CardsDealt');
        state = { ...state, dog, hands, journal: state.journal.map((event, index) =>
            index === lastDeal ? { type: 'CardsDealt', hands, dog } : event) };
    }
    const called = applyAction(state, { type: 'call', player: state.turn!, card });
    if (!called.ok) throw new Error(called.error);
    state = called.state;
    expect(state.partner).toBeNull();
    while (state.turn !== null) {
        for (const seat of [0, 1, 2, 3, 4] as const) {
            const view = getPlayerView(state, seat);
            expect(view).not.toHaveProperty('partner');
            expect(view.journal).not.toContainEqual(expect.objectContaining({ type: 'DogRevealed' }));
            expect(view.journal).not.toContainEqual(expect.objectContaining({ type: 'RoundScored' }));
        }
        const action = getLegalActions(state, state.turn)[0]!;
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(result.error);
        state = result.state;
    }
    expect(getPlayerView(state, 0).partner).toBeNull();
    expect(state.lastScore?.partner).toBeNull();
});

it.each(['garde-sans', 'garde-contre'] as const)('R6 Ne contient aucune carte du chien caché dans le JSON à cinq en %s', contract => {
    let state = createGame({ players: 5, seed: 'projection du chien' });
    const seats = [0, 1, 2, 3, 4] as const;
    for (const [index] of seats.entries()) {
        state = replay(state, [{ type: 'bid', player: state.turn!, bid: index ? 'pass' : contract }]);
    }
    const dog = [...state.dog];
    expect(dog).toHaveLength(3);
    const call = getLegalActions(state, state.turn!).find(action => action.type === 'call' && !dog.includes(action.card))!;
    state = replay(state, [call]);
    for (;;) {
        for (const seat of seats) {
            const json = JSON.stringify(getPlayerView(state, seat));
            for (const card of dog) expect(json).not.toContain(JSON.stringify(card));
        }
        if (state.turn === null) break;
        state = replay(state, [getLegalActions(state, state.turn)[0]!]);
    }
    expect(state.phase).toBe('completed');
});

it('R6 Garde le partenaire visible après le ramassage et pendant les plis suivants', () => {
    const seats = [0, 1, 2, 3, 4] as const;
    const initial: GameState<5> = {
        ...createGame({ players: 5, seed: 'révélation durable' }),
        phase: 'playing', contract: 'garde-sans', taker: 0, partner: 1, calledCard: 'pique:14', turn: 1,
        hands: [
            ['pique:1', 'coeur:1', 'carreau:1'],
            ['pique:14', 'coeur:14', 'carreau:14'],
            ['pique:2', 'coeur:2', 'carreau:2'],
            ['pique:3', 'coeur:3', 'carreau:3'],
            ['pique:4', 'coeur:4', 'carreau:4']
        ]
    };
    for (const seat of seats) expect(getPlayerView(initial, seat)).not.toHaveProperty('partner');
    let state = replay(initial, [{ type: 'play', player: 1, card: 'pique:14' }]);
    for (const seat of seats) expect(getPlayerView(state, seat).partner).toBe(1);
    for (const trick of [1, 2]) {
        while (state.tricks.length < trick) state = replay(state, [getLegalActions(state, state.turn!)[0]!]);
        expect(state.currentTrick).toEqual([]);
        expect(state.tricks).toHaveLength(trick);
        expect(state.phase).toBe('playing');
        for (const seat of seats) expect(getPlayerView(state, seat).partner).toBe(1);
        state = replay(state, [getLegalActions(state, state.turn!)[0]!]);
        expect(state.currentTrick).toHaveLength(1);
        for (const seat of seats) expect(getPlayerView(state, seat).partner).toBe(1);
    }
});

it('Propose la fin libre au siège humain à tout moment et journalise le cumul réel', () => {
    const finish = { type: 'finish', player: 0 } as const;
    const initial = createGame({ players: 4, seed: 'fin libre', rounds: 'libre' });
    expect(initial.turn).not.toBe(0);
    expect(getLegalActions(initial, 0)).toEqual([finish]);
    for (const seat of [1, 2, 3] as const) {
        expect(getLegalActions(initial, seat).some(action => action.type === 'finish')).toBe(false);
    }
    const fixed = createGame({ players: 4, seed: initial.seed, rounds: 2, dealer: 3 });
    expect(getLegalActions(fixed, 0)).not.toContainEqual(finish);

    let state = initial;
    while (state.completed < 1) {
        const player = state.turn!;
        state = step(state, state.phase === 'bidding' && state.bids === 0
            ? { type: 'bid', player, bid: 'garde-sans' }
            : getLegalActions(state, player)[0]!);
    }
    while (state.turn !== 0) state = step(state, getLegalActions(state, state.turn!)[0]!);
    expect(state.scores.some(score => score !== 0)).toBe(true);
    const listed = getLegalActions(state, 0).find(action => action.type === 'finish')!;
    const completed = step(state, listed);
    expect(completed.journal.at(-1)).toEqual({ type: 'GameCompleted', scores: state.scores });
    expect(getLegalActions(completed, 0)).toEqual([]);
    expect(step(initial, finish).phase).toBe('completed');
});

it('Ne révèle pas le partenaire quand la partie libre est arrêtée avant la carte appelée', () => {
    let state = createGame({ players: 5, seed: 'abandon après appel', rounds: 'libre' });
    while (state.phase === 'bidding') {
        const player = state.turn!;
        state = step(state, { type: 'bid', player, bid: player === 0 ? 'garde-sans' : 'pass' });
    }
    state = step(state, { type: 'call', player: 0, card: 'pique:14' });
    expect(state.partner).toBe(4);
    state = step(state, { type: 'slam', player: 0, announce: false });
    expect(state.phase).toBe('playing');
    expect(state.tricks).toHaveLength(0);

    const finished = step(state, { type: 'finish', player: 0 });
    for (const seat of [0, 1, 2, 3, 4] as const) {
        const view = getPlayerView(finished, seat);
        expect(view).not.toHaveProperty('partner');
        expect(view.journal).toContainEqual({ type: 'PartnerCardCalled', player: 0, card: 'pique:14' });
        expect(view.journal.slice(state.journal.length)).toEqual([{ type: 'GameCompleted', scores: state.scores }]);
    }
});
