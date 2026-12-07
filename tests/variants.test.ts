import { expect, it } from 'vitest';
import fc from 'fast-check';
import { chooseAmateur, chooseBeginner } from '../src/ai/policy.js';
import { deck, halfPoints, suits, type Card } from '../src/engine/cards.js';
import { deal, hasPetitSec } from '../src/engine/dealing.js';
import { applyAction, createGame, getLegalActions, getPlayerView, replay,
    type Action, type GameState, type PlayerCount } from '../src/engine/index.js';
import { seedToState, shuffle } from '../src/engine/rng.js';
import { isLegalHandful, legalHandfuls, resolveTrick, type Trick } from '../src/engine/rules.js';
import { contractScore, scoreRound, slamBonus } from '../src/engine/scoring.js';
import { nextSeat, variant, type PlayerId } from '../src/engine/variants.js';
import type { Contract } from '../src/engine/bidding.js';

function step<Players extends PlayerCount>(state: GameState<Players>, action: Action): GameState<Players> {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    return result.state;
}

function reject(state: GameState<PlayerCount>, action: Action): void {
    const snapshot = structuredClone(state);
    expect(applyAction(state, action).ok).toBe(false);
    expect(state).toEqual(snapshot);
}

function auction<Players extends PlayerCount>(initial: GameState<Players>, contract: Contract) {
    let state = initial;
    for (let i = 0; i < state.players; i++) {
        state = step(state, { type: 'bid', player: state.turn!, bid: i ? 'pass' : contract });
    }
    return state;
}

const counts = [3, 4, 5] as const;
const kings = suits.map((suit): Card => `${suit}:14`);
const queens = suits.map((suit): Card => `${suit}:13`);
const knights = suits.map((suit): Card => `${suit}:12`);
const jacks = suits.map((suit): Card => `${suit}:11`);
const trumps = deck.slice(56, 77);
const readyToCall = (contract: Contract = 'garde') => auction(createGame({ players: 5, seed: 'appel' }), contract);
const tricksWonBy = (players: PlayerCount, winner: PlayerId): Trick[] =>
    Array.from({ length: variant(players).handSize }, () => ({ winner, plays: [] }));

it.each([[3, 24, 6, 4], [4, 18, 6, 3], [5, 15, 3, 3]] as const)(
    'T01 Distribution à %i joueurs', (players, handSize, dogSize, packetSize) => {
        expect(variant(players)).toMatchObject({ handSize, dogSize, packetSize });
        for (const seed of ['distribution', 'donne', '']) {
            const state = createGame({ players, seed });
            for (const event of state.journal) {
                if (event.type !== 'CardsDealt') continue;
                expect(event.hands.map(hand => hand.length)).toEqual(Array<number>(players).fill(handSize));
                expect(event.dog).toHaveLength(dogSize);
                expect(new Set([...event.hands.flat(), ...event.dog])).toEqual(new Set(deck));
            }
        }
    }
);

it('T02 Configuration et rotation des sièges', () => {
    for (const players of [0, 2, 6, 3.5, NaN]) {
        expect(() => createGame({ players: players as PlayerCount, seed: '' })).toThrow(RangeError);
    }
    for (const players of counts) {
        const { seats } = variant(players);
        expect(seats).toEqual(Array.from({ length: players }, (_, seat) => seat));
        for (const seat of seats) expect(nextSeat(seat, players)).toBe((seat + 1) % players);
        for (const dealer of [-1, players, 1.5]) {
            expect(() => createGame({ players, dealer: dealer as PlayerId, seed: '' })).toThrow(RangeError);
        }
    }
});

it.each([[3, 'petit-17099', 'petit-22081'], [4, 'petit-1169', 'petit-536'], [5, 'petit-73', 'petit-126']] as const)(
    'T03 Petit sec avant les enchères à %i joueurs', (players, dry, withExcuse) => {
        const dealer = variant(players).seats.at(-1)!;
        expect(deal(seedToState(dry), dealer, players).hands.some(hasPetitSec)).toBe(true);
        const first = deal(seedToState(withExcuse), dealer, players);
        expect(first.hands.some(hand => hand.includes('atout:1') && hand.includes('excuse')
            && hand.filter(card => card.startsWith('atout:')).length === 1)).toBe(true);
        for (const [seed, cancelled] of [[dry, true], [withExcuse, false]] as const) {
            const state = createGame({ players, dealer, seed });
            expect(state.phase).toBe('bidding');
            expect(state.journal.some(event => event.type === 'RoundCancelled' && event.reason === 'petit-sec')).toBe(cancelled);
            expect(state.dealer).toBe(cancelled ? 0 : dealer);
            expect(state.hands.some(hasPetitSec)).toBe(false);
        }
    }
);

it.each(counts)('T04 Un seul tour d’enchères à %i joueurs', players => {
    let state: GameState<PlayerCount> = createGame({ players, seed: 'enchères' });
    const first = state.turn!;
    const dealer = state.dealer;
    for (let i = 0; i < players; i++) {
        expect(state.turn).toBe((first + i) % players);
        expect(state.journal.some(event => event.type === 'RoundCancelled')).toBe(false);
        state = step(state, { type: 'bid', player: state.turn!, bid: 'pass' });
    }
    expect(state.journal).toContainEqual({ type: 'RoundCancelled', reason: 'tous-passent' });
    expect(state.dealer).toBe(nextSeat(dealer, players));
    expect(state.bids).toBe(0);
});

it.each([[3, 6], [4, 6], [5, 3]] as const)('T05 Écart à %i joueurs', (players, dogSize) => {
    let state = auction(createGame({ players, seed: 'écart' }), 'garde');
    const player = state.turn!;
    if (players === 5) state = step(state, { type: 'call', player, card: 'pique:14' });
    expect(state.phase).toBe('discard');
    const plain = deck.slice(0, dogSize);
    const protectedCards: Card[] = ['pique:14', 'atout:1', 'atout:21', 'excuse'];
    const hand: Card[] = [...plain, ...protectedCards, 'atout:2'];
    state = { ...state, hands: state.hands.map((cards, seat) => seat === player ? hand : cards) };
    const action = { type: 'discard', player, cards: plain } as const;
    expect(getLegalActions(state, player)).toEqual([action]);
    for (const card of [...protectedCards, 'atout:2'] as const) {
        reject(state, { ...action, cards: [...plain.slice(1), card] });
    }
    reject(state, { ...action, cards: plain.slice(1) });
    expect(step(state, action).discard).toHaveLength(dogSize);
    const short = { ...state, hands: state.hands.map((cards, seat) => seat === player ? hand.slice(1) : cards) };
    const forced = step(short, { ...action, cards: [...plain.slice(1), 'atout:2'] });
    expect(forced.journal.at(-1)).toEqual({ type: 'DiscardValidated', player, trumps: ['atout:2'] });
});

it.each([[3, [13, 15, 18]], [4, [10, 13, 15]], [5, [8, 10, 13]]] as const)(
    'T06 Seuils et primes des poignées à %i joueurs', (players, sizes) => {
        expect(variant(players).handfulSizes).toEqual(sizes);
        const context = { players, taker: 0, partner: null } as const;
        for (const [i, size] of sizes.entries()) {
            const cards: Card[] = [...trumps.slice(0, size - 1), 'excuse'];
            const entry = { player: 1, cards, size } as const;
            expect(isLegalHandful(cards, cards, players)).toBe(true);
            expect(isLegalHandful([...cards, trumps[size]!], cards, players)).toBe(false);
            expect(legalHandfuls(cards, players)).toContainEqual(cards);
            expect(isLegalHandful(trumps, trumps.slice(-size), players)).toBe(true);
            const offered = legalHandfuls(trumps, players).filter(handful => handful.length === size);
            expect(offered).toEqual([trumps.slice(0, size)]);
            for (const contract of ['petite', 'garde', 'garde-sans', 'garde-contre'] as const) {
                const attack = tricksWonBy(players, 0);
                attack[0]!.plays = deck.map(card => ({ player: 0, card }));
                const won = scoreRound(context, contract, attack, [], [entry], false);
                const lost = scoreRound(context, contract, tricksWonBy(players, 1), [], [entry], false);
                expect([won.handful, lost.handful]).toEqual([40 + 20 * i, -40 - 20 * i]);
            }
        }
        expect(isLegalHandful(trumps, trumps.slice(0, 11), players)).toBe(false);
    }
);

it('T06 Accepte une poignée légale différente de la proposition canonique', () => {
    const hand = [...trumps.slice(0, 20), ...deck.slice(0, 4)];
    const state: GameState<3> = {
        ...createGame({ players: 3, seed: 'poignée canonique' }), phase: 'playing', turn: 0, taker: 0,
        hands: [hand, [], []]
    };
    const offered = getLegalActions(state, 0).filter(action => action.type === 'handful');
    expect(offered.map(action => action.cards)).toEqual([13, 15, 18].map(size => trumps.slice(0, size)));
    const action = { type: 'handful', player: 0, cards: hand.slice(1, 14) } as const;
    expect(offered).not.toContainEqual(action);
    expect(step(state, action).handfuls).toEqual([{ player: 0, cards: action.cards, size: 13 }]);
});

it('T07 Surcoupe obligatoire sur le partenaire', () => {
    const state: GameState<5> = {
        ...createGame({ players: 5, seed: 'surcoupe' }), phase: 'playing', turn: 1, taker: 0, partner: 1,
        currentTrick: [{ player: 0, card: 'atout:10' }], hands: [[], ['atout:8', 'atout:11'], [], [], []]
    };
    expect(getLegalActions(state, 1)).toEqual([{ type: 'play', player: 1, card: 'atout:11' }]);
    reject(state, { type: 'play', player: 1, card: 'atout:8' });
});

it('T08 Appel public avant la révélation du chien', () => {
    const initial = createGame({ players: 5, seed: 'appel' });
    reject(initial, { type: 'call', player: initial.turn!, card: kings[0]! });
    const state = readyToCall();
    const player = state.turn!;
    expect(state.phase).toBe('call');
    expect(state.journal.some(event => event.type === 'DogRevealed')).toBe(false);
    for (const [hand, legal] of [[[], kings], [kings, [...kings, ...queens]], [[...kings, ...queens], [...kings, ...queens, ...knights]]]) {
        const call = { ...state, hands: state.hands.map((cards, seat) => seat === player ? hand! : cards) };
        expect(getLegalActions(call, player)).toEqual(legal!.map(card => ({ type: 'call', player, card })));
        for (const card of deck.filter(card => !legal!.includes(card))) reject(call, { type: 'call', player, card });
    }
    const card = kings[0]!;
    const next = step(state, { type: 'call', player, card });
    expect(next.phase).toBe('discard');
    expect(next.journal.slice(-2)).toEqual([
        { type: 'PartnerCardCalled', player, card }, { type: 'DogRevealed', cards: state.dog }
    ]);
});

it('R4 Ouvre les appels de valets après les quatre rois, dames et cavaliers', () => {
    const state = readyToCall();
    const player = state.turn!;
    const honors = [...kings, ...queens, ...knights];
    const withHand = (hand: Card[]) => ({
        ...state, hands: state.hands.map((cards, seat) => seat === player ? hand : cards)
    });
    const full = withHand(honors);
    expect(getLegalActions(full, player)).toEqual([...honors, ...jacks].map(card => ({ type: 'call', player, card })));
    for (const card of jacks) {
        const action = { type: 'call', player, card } as const;
        expect(step(full, action).calledCard).toBe(card);
        for (const missing of honors) reject(withHand(honors.filter(honor => honor !== missing)), action);
    }
});

it('T09 Partenaire, appel à soi-même et appel au chien', () => {
    const ready = readyToCall('garde-contre');
    const player = ready.turn!;
    const card = kings[0]!;
    for (const owner of [...variant(5).seats, null]) {
        const hands = ready.hands.map((_, seat): Card[] => seat === owner ? [card] : []);
        const state = { ...ready, hands, dog: owner === null ? [card] : [] };
        const called = step(state, { type: 'call', player, card });
        expect(called.partner).toBe(owner === player ? null : owner);
        expect(called.dog).toEqual(state.dog);
    }
});

it('T10 Couleur appelée à la première carte seulement', () => {
    const state: GameState<5> = {
        ...createGame({ players: 5, seed: 'entame' }), phase: 'playing', turn: 0, taker: 1,
        calledCard: 'pique:14', hands: [['pique:1', 'pique:14', 'atout:7'], [], [], [], []]
    };
    const plays = (position: GameState<5>) => getLegalActions(position, 0).flatMap(action => action.type === 'play' ? [action.card] : []);
    expect(plays(state)).toEqual(['pique:14', 'atout:7']);
    reject(state, { type: 'play', player: 0, card: 'pique:1' });
    expect(plays({ ...state, hands: [['pique:1'], [], [], [], []] })).toEqual(['pique:1']);
    expect(plays({ ...state, tricks: [{ winner: 0, plays: [] }] })).toEqual(state.hands[0]);
    expect(plays({ ...state, currentTrick: [{ player: 4, card: 'excuse' }] })).toEqual(state.hands[0]);
});

it('T12 Compensation, Petit au bout et chelem du camp à cinq', () => {
    const context = { players: 5, taker: 0, partner: 2 } as const;
    const tricks = tricksWonBy(5, 0);
    tricks[0] = { winner: 2, plays: [{ player: 0, card: 'excuse' }] };
    const sameCamp = scoreRound(context, 'garde', tricks, [], [], false);
    expect([sameCamp.takerHalfPoints, sameCamp.defenseHalfPoints, sameCamp.bouts, sameCamp.slam]).toEqual([9, 0, 1, 400]);
    tricks[0].winner = 1;
    const compensation = scoreRound(context, 'garde', tricks, [], [], false);
    expect([compensation.takerHalfPoints, compensation.defenseHalfPoints, compensation.bouts]).toEqual([8, 1, 1]);
    tricks[0] = { winner: 0, plays: [] };
    tricks[13] = { winner: 2, plays: [{ player: 3, card: 'atout:1' }] };
    tricks[14] = resolveTrick([{ player: 2, card: 'excuse' }, { player: 1, card: 'atout:21' }], tricks.slice(0, 14), context);
    expect(tricks[14].winner).toBe(2);
    expect(scoreRound(context, 'garde', tricks, [], [], true)).toMatchObject({ petitAuBout: 40, bouts: 3, slam: 800 });
});

it('T13 Répartition à somme nulle pour les trois variantes', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 78 }), fc.boolean(), (cards, slam) => {
        for (const [players, partner, factors] of [
            [3, null, [2, -1, -1]], [4, null, [3, -1, -1, -1]],
            [5, 2, [2, -1, 1, -1, -1]], [5, null, [4, -1, -1, -1, -1]]
        ] as const) {
            const context = { players, taker: 0, partner } as const;
            const score = scoreRound(context, 'garde-sans', tricksWonBy(players, 0), deck.slice(0, cards), [], slam);
            expect(score.partner).toBe(partner);
            expect(score.scores).toEqual(factors.map(factor => score.total === 0 ? 0 : factor * score.total));
            expect(score.scores.reduce((sum, value) => sum + value, 0)).toBe(0);
        }
    }));
});

it.each([112, 102, 82, 72])('T14 Arrondi FFT pour le seuil de %i demi-points', (target) => {
    const bouts = [112, 102, 82, 72].indexOf(target);
    expect([-2, -1, 0, 1, 2].map(delta => contractScore(target + delta, bouts, 'petite')))
        .toEqual([
            { target, won: false, margin: 2, base: -52 }, { target, won: false, margin: 2, base: -52 },
            { target, won: true, margin: 0, base: 50 }, { target, won: true, margin: 2, base: 52 },
            { target, won: true, margin: 2, base: 52 }
        ]);
});

it.each(counts)('T15 Excuse réservée et primes du chelem à %i joueurs', players => {
    const state: GameState<PlayerCount> = {
        ...createGame({ players, seed: 'chelem' }), phase: 'playing', turn: 0, taker: 0, announced: true,
        hands: variant(players).seats.map(seat => seat === 0 ? ['excuse', 'atout:21'] : [])
    };
    const excuse = { type: 'play', player: 0, card: 'excuse' } as const;
    reject(state, excuse);
    expect(getLegalActions(state, 0)).toEqual([{ ...excuse, card: 'atout:21' }]);
    expect(getLegalActions({ ...state, tricks: [{ winner: 1, plays: [] }] }, 0)).toContainEqual(excuse);
    const attack = tricksWonBy(players, 0);
    attack.at(-2)!.plays = [{ player: 0, card: 'atout:1' }];
    const prior = attack.slice(0, -1);
    expect(getLegalActions({ ...state, tricks: prior, hands: [['excuse'], [], [], [], []] }, 0)).toEqual([excuse]);
    attack[prior.length] = resolveTrick([excuse, { player: 1, card: 'atout:21' }], prior, state);
    expect(attack.at(-1)?.winner).toBe(0);
    expect(scoreRound({ players, taker: 0, partner: null }, 'garde-contre', attack, [], [], true))
        .toMatchObject({ petitAuBout: 120, slam: 800 });
    expect(slamBonus(attack, state, false)).toBe(400);
    attack[0]!.winner = 1;
    expect(slamBonus(attack, state, true)).toBe(-400);
    expect(slamBonus(tricksWonBy(players, 1), state, false)).toBe(-400);
});

it('T15 Le partenaire réserve aussi son Excuse pendant le chelem', () => {
    const state: GameState<5> = {
        ...createGame({ players: 5, seed: 'chelem à deux' }), phase: 'playing', turn: 2, taker: 0,
        partner: 2, calledCard: 'pique:14', announced: true,
        hands: [[], [], ['excuse', 'pique:14'], [], []],
        tricks: [{ winner: 0, plays: [] }, { winner: 2, plays: [] }]
    };
    const excuse = { type: 'play', player: 2, card: 'excuse' } as const;
    reject(state, excuse);
    expect(getLegalActions(state, 2)).toEqual([{ ...excuse, card: 'pique:14' }]);
    expect(getLegalActions({ ...state, tricks: [...state.tricks, { winner: 3, plays: [] }] }, 2)).toContainEqual(excuse);
});

it.each([3, 5] as const)('T17 Rejeu déterministe et aller-retour JSON à %i joueurs', players => {
    const initial = createGame({ players, seed: 'rejeu', rounds: 2 });
    const actions: Action[] = [];
    let state = initial;
    while (state.turn !== null) {
        const action: Action = state.phase === 'bidding' && state.bids === 0
            ? { type: 'bid', player: state.turn, bid: 'garde-sans' }
            : getLegalActions(state, state.turn)[0]!;
        actions.push(action);
        state = step(state, action);
    }
    expect(state.completed).toBe(2);
    expect(replay(JSON.parse(JSON.stringify(initial)) as typeof initial, actions)).toEqual(state);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
});

it.each(counts)('Les IA jouent légalement sans annoncer de chelem à %i joueurs', players => {
    for (const choose of [chooseAmateur, chooseBeginner]) {
        let state = auction(createGame({ players, seed: 'politique' }), 'garde-sans');
        while (state.turn !== null) {
            const view = getPlayerView(state, state.turn);
            const [action] = choose(view);
            expect(view.legalActions).toContainEqual(action);
            if (action.type === 'slam') expect(action.announce).toBe(false);
            state = step(state, action);
        }
        expect(state.completed).toBe(1);
    }
});

it('I01 Appelle la figure admissible absente de la couleur la plus longue', () => {
    const state = readyToCall();
    const player = state.turn!;
    const examples: [Card[], Card][] = [
        [['pique:14', 'pique:1', 'pique:2', 'pique:3', 'coeur:1', 'coeur:2'], 'coeur:14'],
        [[...kings, 'carreau:1', 'carreau:2'], 'carreau:13'],
        [[...kings, ...queens, 'carreau:1', 'carreau:2'], 'carreau:12'],
        [[...kings, ...queens, ...knights, 'carreau:1', 'carreau:2'], 'carreau:11']
    ];
    for (const [hand, card] of examples) {
        const view = getPlayerView({ ...state, hands: state.hands.map((cards, seat) => seat === player ? hand : cards) }, player);
        for (const choose of [chooseAmateur, chooseBeginner]) {
            const [action] = choose(view);
            expect(action).toEqual({ type: 'call', player, card });
            expect(view.legalActions).toContainEqual(action);
        }
    }
});

it.each([
    [3, 4, [13, 26, 39, 52, 65, 74]],
    [4, 3, [13, 26, 39, 52, 65, 75]],
    [5, 3, [16, 32, 48]]
] as const)('R5 Distribue le paquet mélangé par paquets avec le chien intercalé à %i joueurs',
    (players, packetSize, dogPositions) => {
        const rng = seedToState('ordre du paquet');
        const [shuffled, next] = shuffle(deck, rng);
        const distribution = deal(rng, 1, players);
        const positions = new Set<number>(dogPositions);
        expect(distribution.rng).toEqual(next);
        expect(distribution.dog).toEqual(dogPositions.map(position => shuffled[position - 1]));
        const inHands = shuffled.filter((_, index) => !positions.has(index + 1));
        const reconstructed: Card[] = [];
        for (let offset = 0; offset < inHands.length / players; offset += packetSize) {
            for (let step = 0; step < players; step++) {
                const seat = (2 + step) % players;
                reconstructed.push(...distribution.hands[seat]!.slice(offset, offset + packetSize));
            }
        }
        expect(reconstructed).toEqual(inHands);
    });

it('R6 Donne la première carte au siège après le donneur à trois', () => {
    const rng = seedToState('première carte');
    const [shuffled] = shuffle(deck, rng);
    expect(deal(rng, 2, 3).hands[0]![0]).toBe(shuffled[0]);
});

it.each(counts)('R2 Laisse quatre points à la défense pour son Excuse au dernier pli à %i joueurs', players => {
    const context = { players, taker: 0, partner: players === 5 ? 2 : null } as const;
    const tricks = tricksWonBy(players, 0);
    const lastCards = (['atout:21', 'excuse', 'pique:1', 'coeur:1', 'carreau:1'] satisfies Card[]).slice(0, players);
    const remaining = deck.filter(card => !lastCards.some(last => last === card));
    const reserve = remaining.splice(0, variant(players).dogSize);
    const seats = variant(players).seats;
    for (const [index, trick] of tricks.slice(0, -1).entries()) {
        trick.winner = players === 5 && index % 2 ? 2 : 0;
        trick.plays = seats.map(player => ({ player, card: remaining[index * players + player]! }));
    }
    const last = resolveTrick(seats.map(player => ({ player, card: lastCards[player]! })), tricks.slice(0, -1), context);
    expect(last.winner).toBe(0);
    tricks[tricks.length - 1] = last;
    for (const announced of [false, true]) {
        expect(scoreRound(context, 'garde', tricks, reserve, [], announced)).toMatchObject({
            takerHalfPoints: 174, defenseHalfPoints: 8, bouts: 2, target: 82, won: true, slam: announced ? 800 : 400
        });
    }
});

it.each(counts)('R3 Remontre les atouts écartés avec la triple poignée à %i joueurs', players => {
    const { handSize, dogSize, handfulSizes: [simple, , triple] } = variant(players);
    const totalTrumps = players === 3 ? 21 : triple;
    const allTrumps = trumps.slice(0, totalTrumps);
    const plain = deck.slice(0, handSize + dogSize - kings.length - totalTrumps);
    const discardedTrumps = allTrumps.slice(1, 1 + dogSize - plain.length);
    const discard = [...plain, ...discardedTrumps];
    const hand = [...kings, ...allTrumps, ...plain];
    const initial: GameState<PlayerCount> = {
        ...createGame({ players, seed: 'triple à l’écart' }), phase: 'discard', contract: 'garde', turn: 0,
        taker: 0, dog: [], hands: variant(players).seats.map(seat => seat === 0 ? hand : [])
    };
    const afterDiscard = step(initial, { type: 'discard', player: 0, cards: discard });
    expect(afterDiscard.journal.at(-1)).toEqual({ type: 'DiscardValidated', player: 0, trumps: discardedTrumps });
    const state = step(afterDiscard, { type: 'slam', player: 0, announce: true });
    const triples = getLegalActions(state, 0).filter(action => action.type === 'handful' && action.cards.length === triple);
    expect(triples.length).toBeGreaterThan(0);
    const keptTrumps = allTrumps.filter(card => !discardedTrumps.includes(card));
    const cards = [...keptTrumps.slice(0, triple - discardedTrumps.length), ...discardedTrumps];
    const declaration = { type: 'handful', player: 0, cards } as const;
    expect(triples).toContainEqual(declaration);
    expect(step(state, declaration).journal.at(-1)).toEqual({ type: 'HandfulDeclared', player: 0, size: triple, cards });
    expect(getLegalActions(state, 0)).not.toContainEqual({ type: 'play', player: 0, card: discardedTrumps[0] });
    const withoutKings = { ...state, hands: [state.hands[0]!.map(card => card === kings[0] ? 'pique:6' : card), ...state.hands.slice(1)] };
    reject(withoutKings, declaration);
    reject(state, { ...declaration, cards: [...cards.slice(0, -1), 'pique:14'] });
    reject(state, { ...declaration, cards: [...cards.slice(0, simple - 1), discardedTrumps[0]!] });
    if (players === 3) reject(state, { ...declaration, cards: keptTrumps.slice(0, triple) });
});

it.each([3, 5] as const)('R6 Crédite le chien de Garde contre à la défense à %i joueurs', players => {
    const { dog } = deal(seedToState('chien contre'), 0, players);
    const context = { players, taker: 0, partner: players === 5 ? 2 : null } as const;
    const tricks = tricksWonBy(players, 0);
    const cards = deck.filter(card => !dog.includes(card));
    for (const [index, trick] of tricks.entries()) {
        const plays = cards.slice(index * players, (index + 1) * players);
        const excuse = plays.indexOf('excuse');
        if (excuse > 0) [plays[0], plays[excuse]] = [plays[excuse]!, plays[0]!];
        trick.plays = variant(players).seats.map(player => ({ player, card: plays[player]! }));
    }
    const dogPoints = dog.reduce((points, card) => points + halfPoints(card), 0);
    expect(scoreRound(context, 'garde-contre', tricks, dog, [], false)).toMatchObject({
        defenseHalfPoints: dogPoints, takerHalfPoints: 182 - dogPoints
    });
});


it.each(counts)('I05 Décline le chelem sur 200 positions à %i joueurs', players => {
    for (let index = 0; index < 200; index++) {
        let state = auction(createGame({ players, seed: `chelem-${players}-${index}` }), 'garde-sans');
        if (state.phase === 'call') state = step(state, chooseAmateur(getPlayerView(state, state.turn!))[0]);
        const view = getPlayerView(state, state.turn!);
        expect(view.phase).toBe('slam');
        const memory = seedToState(`chelem-${index}`);
        for (const choose of [chooseAmateur, chooseBeginner]) {
            expect(choose(view, memory)[0]).toEqual({ type: 'slam', player: view.player, announce: false });
        }
    }
});
