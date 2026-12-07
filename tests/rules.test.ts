import { expect, it } from 'vitest';
import { deal, hasPetitSec } from '../src/engine/dealing.js';
import { deck, type Card } from '../src/engine/cards.js';
import { isLegalDiscard, legalDiscards } from '../src/engine/discard.js';
import { isLegalHandful, legalCards, legalHandfuls, resolveTrick, type Play, type Trick } from '../src/engine/rules.js';
import { contractScore, petitBonus, scoreRound, slamBonus } from '../src/engine/scoring.js';
import { seedToState, randomInt, nextUint32 } from '../src/engine/rng.js';
import { applyAction, calculateScore, createGame, getLegalActions, type Action, type GameState } from '../src/engine/index.js';
import { seats } from '../src/engine/variants.js';

export function step(state: GameState, action: Action): GameState {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.error);
    return result.state;
}

function reject(state: GameState, action: Action): void {
    const before = structuredClone(state);
    expect(applyAction(state, action).ok).toBe(false);
    expect(state).toEqual(before);
}

function bidRound(state: GameState, bid: 'petite' | 'garde' | 'garde-sans' | 'garde-contre', later = false): GameState {
    for (let i = 0; i < 4; i++) state = step(state, {
        type: 'bid', player: state.turn!, bid: i === (later ? 2 : 0) ? bid : 'pass'
    });
    return state;
}

it('distribue dans l’ordre après le donneur et remplace immédiatement un Petit sec', () => {
    const rng = seedToState('donne');
    const first = deal(rng, 0);
    const second = deal(rng, 1);
    expect(first.hands.map(hand => hand.length)).toEqual([18, 18, 18, 18]);
    expect(first.dog).toHaveLength(6);
    expect(first.hands[1]).toEqual(second.hands[2]);
    for (const [cards, sec] of [
        [['atout:1', 'pique:1'], true],
        [['atout:1', 'excuse'], false],
        [['atout:1', 'atout:2'], false],
        [['atout:2'], false],
        [['pique:1'], false]
    ] as const) expect(hasPetitSec(cards)).toBe(sec);
    const seed = Array.from({ length: 10_000 }, (_, i) => String(i))
        .find(value => deal(seedToState(value), 2).hands.some(hasPetitSec))!;
    const game = createGame({ players: 4, dealer: 2, seed });
    expect(game.journal.slice(1, 5).map(event => event.type)).toEqual([
        'RoundStarted', 'CardsDealt', 'RoundCancelled', 'RoundStarted'
    ]);
    expect(game.journal[3]).toEqual({ type: 'RoundCancelled', reason: 'petit-sec' });
    expect(game.dealer).toBe(3);
    expect(game.completed).toBe(0);
});

it('n’accorde qu’une enchère par siège et tourne le donneur si tous passent', () => {
    let game = createGame({ players: 4, seed: 'enchères', dealer: 3 });
    expect(game.turn).toBe(0);
    expect(getLegalActions(game, 2)).toEqual([]);
    reject(game, { type: 'bid', player: 2, bid: 'petite' });
    reject(game, { type: 'play', player: 0, card: 'atout:1' });
    reject(game, { type: 'discard', player: 0, cards: [] });
    reject(game, { type: 'handful', player: 0, cards: [] });
    reject(game, { type: 'slam', player: 0, announce: true });
    const bid = step(game, { type: 'bid', player: 0, bid: 'garde' });
    expect(getLegalActions(bid, 1)).toEqual(['pass', 'garde-sans', 'garde-contre'].map(value => ({
        type: 'bid', player: 1, bid: value
    })));
    reject(bid, { type: 'bid', player: 1, bid: 'garde' });
    reject(bid, { type: 'bid', player: 1, bid: 'petite' });
    for (let i = 0; i < 4; i++) game = step(game, { type: 'bid', player: game.turn!, bid: 'pass' });
    expect(game.dealer).toBe(0);
    expect(game.completed).toBe(0);
    expect(game.journal).toContainEqual({ type: 'RoundCancelled', reason: 'tous-passent' });
});

it.each(['petite', 'garde', 'garde-sans', 'garde-contre'] as const)('traite le chien et l’entame en %s', contract => {
    const initial = createGame({ players: 4, seed: 'chien' });
    let state = bidRound(initial, contract, true);
    expect(calculateScore(state)).toBeUndefined();
    if (contract === 'petite' || contract === 'garde') {
        expect(state.journal).toContainEqual({ type: 'DogRevealed', cards: initial.dog });
        expect(state.hands[state.taker!]).toHaveLength(24);
        state = step(state, getLegalActions(state, state.taker!)[0]!);
        expect(state.discard).toHaveLength(6);
        expect(state.hands[state.taker!]).toHaveLength(18);
    } else {
        expect(state.dog).toEqual(initial.dog);
        expect(state.journal.some(event => event.type === 'DogRevealed')).toBe(false);
    }
    const announced = step(state, { type: 'slam', player: state.taker!, announce: true });
    expect(announced.turn).toBe(state.taker);
    expect(announced.journal.at(-1)).toEqual({ type: 'SlamDeclared', player: state.taker });
    expect(step(state, { type: 'slam', player: state.taker!, announce: false }).turn).toBe(1);
});

it('écarte six cartes ordinaires, impose les atouts strictement nécessaires et protège rois et bouts', () => {
    const ordinary = deck.slice(0, 6);
    const hand: Card[] = [...ordinary, 'atout:2', 'pique:14', 'atout:1', 'atout:21', 'excuse'];
    expect(legalDiscards(hand)).toEqual([ordinary]);
    for (const card of hand.slice(6)) expect(isLegalDiscard(hand, [...ordinary.slice(1), card])).toBe(false);
    expect(isLegalDiscard(hand, [...ordinary.slice(1), ordinary[1]!])).toBe(false);
    expect(isLegalDiscard(hand, [...ordinary.slice(1), 'coeur:1'])).toBe(false);
    expect(isLegalDiscard(hand, ordinary.slice(1))).toBe(false);
    const short = hand.slice(1);
    const needed: Card[] = [...ordinary.slice(1), 'atout:2'];
    expect(legalDiscards(short)).toEqual([needed]);
    expect(isLegalDiscard(short, needed)).toBe(true);
    const bid = bidRound(createGame({ players: 4, seed: 'écart' }), 'garde');
    const state = { ...bid, hands: bid.hands.map((cards, player) => player === bid.taker ? short : cards) };
    reject(state, { type: 'discard', player: state.taker!, cards: [...ordinary.slice(1), 'pique:14'] });
    expect(step(state, { type: 'discard', player: state.taker!, cards: needed }).journal.at(-1))
        .toEqual({ type: 'DiscardValidated', player: state.taker, trumps: ['atout:2'] });
});

it('fournit, coupe, monte, sous-coupe ou défausse, en gardant toujours l’Excuse jouable', () => {
    const suit: Play = { player: 0, card: 'coeur:9' };
    const trump: Play = { player: 1, card: 'atout:10' };
    const excuse: Play = { player: 3, card: 'excuse' };
    expect(legalCards(['coeur:1', 'coeur:14', 'atout:20', 'excuse'], [suit, trump])).toEqual(['coeur:1', 'coeur:14', 'excuse']);
    expect(legalCards(['pique:1', 'atout:5', 'excuse'], [suit])).toEqual(['atout:5', 'excuse']);
    expect(legalCards(['pique:1', 'atout:5', 'excuse'], [suit, trump])).toEqual(['atout:5', 'excuse']);
    expect(legalCards(['atout:5', 'atout:13', 'excuse'], [trump])).toEqual(['atout:13', 'excuse']);
    expect(legalCards(['atout:5', 'atout:13', 'excuse'], [suit, trump])).toEqual(['atout:13', 'excuse']);
    expect(legalCards(['pique:1', 'excuse'], [trump])).toEqual(['pique:1', 'excuse']);
    expect(legalCards(['pique:1', 'excuse'], [excuse])).toEqual(['pique:1', 'excuse']);
    expect(legalCards(['pique:1', 'coeur:1'], [excuse, suit])).toEqual(['coeur:1']);
    expect(resolveTrick([excuse, suit, trump, { player: 2, card: 'coeur:14' }], [], 0).winner).toBe(1);
    expect(resolveTrick([excuse, suit, { player: 1, card: 'pique:14' }, { player: 2, card: 'coeur:14' }], [], 0).winner).toBe(2);
});

it('montre exactement le seuil de poignée et ne cache aucun atout si elle montre l’Excuse', () => {
    const trumps = deck.slice(56, 71);
    for (const size of [10, 13, 15]) {
        const cards = [...trumps.slice(0, size - 1), 'excuse' as const];
        expect(isLegalHandful(cards, cards)).toBe(true);
        expect(isLegalHandful(trumps, trumps.slice(0, size))).toBe(true);
        expect(isLegalHandful([...trumps, 'excuse'], cards)).toBe(false);
        expect(legalHandfuls(cards)).toContainEqual(cards);
        expect(isLegalHandful(trumps, cards)).toBe(false);
    }
    expect(isLegalHandful(trumps, trumps.slice(0, 11))).toBe(false);
    expect(isLegalHandful(trumps, Array.from({ length: 10 }, () => trumps[0]!))).toBe(false);
    const wrong: Card[] = [...trumps.slice(0, 9), 'coeur:1'];
    expect(isLegalHandful(wrong, wrong)).toBe(false);
    const ready = bidRound(createGame({ players: 4, seed: 'poignée' }), 'garde-sans');
    const playing = step(ready, { type: 'slam', player: ready.taker!, announce: true });
    const player = playing.turn!;
    const cards = trumps.slice(0, 10);
    const state = { ...playing, hands: playing.hands.map((hand, seat) =>
        seat === player ? [...cards, ...deck.slice(0, 8)] : hand) };
    const action = { type: 'handful', player, cards } as const;
    expect(getLegalActions(state, player)).toContainEqual(action);
    const declared = step(state, action);
    expect(declared.turn).toBe(player);
    expect(declared.journal.at(-1)).toMatchObject({ type: 'HandfulDeclared', size: 10 });
    reject(declared, action);
    reject(state, { ...action, cards: [...cards.slice(1), trumps[10]!] });
    const afterFirst = { ...state, hands: state.hands.map((hand, seat) => seat === player ? hand.slice(0, -1) : hand) };
    reject(afterFirst, action);
});

const emptyTricks = (winner: 0 | 1): Trick[] => Array.from({ length: 18 }, () => ({ winner, plays: [] }));

it('rend l’Excuse à son camp avec compensation, sauf au dernier pli ordinaire', () => {
    const tricks = emptyTricks(1);
    tricks[0]!.plays = [{ player: 0, card: 'excuse' }];
    const score = scoreRound(0, 'petite', tricks, [], [], false);
    expect([score.takerHalfPoints, score.defenseHalfPoints, score.bouts]).toEqual([8, 1, 1]);
    tricks[0]!.plays = [{ player: 2, card: 'excuse' }];
    expect(scoreRound(0, 'petite', tricks, [], [], false).defenseHalfPoints).toBe(9);
    tricks[0]!.winner = 0;
    expect(scoreRound(0, 'petite', tricks, [], [], false).takerHalfPoints).toBe(1);
    tricks[0]!.plays = [];
    const last: Play[] = [{ player: 0, card: 'excuse' }, { player: 1, card: 'atout:21' }];
    tricks[17] = resolveTrick(last, tricks.slice(0, 17), 0);
    expect(tricks[17].winner).toBe(1);
    expect(scoreRound(0, 'petite', tricks, [], [], false).defenseHalfPoints).toBe(18);
    const slam = emptyTricks(0);
    slam[17] = resolveTrick(last, slam.slice(0, 17), 0);
    expect(slam[17].winner).toBe(0);
    expect(scoreRound(0, 'petite', slam, [], [], true).bouts).toBe(2);
    expect(resolveTrick(last, [tricks[0]!, ...tricks.slice(1, 17)], 0).winner).toBe(1);
});

it('réussit le chelem annoncé quand le preneur joue l’Excuse au dix-huitième pli', () => {
    const taker = 0;
    const contract = 'garde-sans';
    const dog = deck.slice(0, 6);
    // Le preneur entame avec les 17 plus hauts atouts. Le premier défenseur
    // fournit d’abord les quatre atouts restants, puis défausse comme les autres.
    const takerHand: Card[] = [...deck.slice(-18, -1).reverse(), 'excuse'];
    const defenseCards = deck.slice(6).filter(card => !takerHand.includes(card)).reverse();
    const hands = [takerHand, defenseCards.slice(0, 18), defenseCards.slice(18, 36), defenseCards.slice(36)];
    let state: GameState = {
        ...createGame({ players: 4, seed: 'chelem avec l’Excuse' }),
        phase: 'slam', turn: taker, taker, contract, hands, dog
    };
    state = step(state, { type: 'slam', player: taker, announce: true });
    for (let trick = 0; trick < 18; trick++) {
        for (const player of seats) {
            state = step(state, { type: 'play', player, card: hands[player]![trick]! });
        }
    }

    expect(state.phase).toBe('completed');
    expect(state.tricks.slice(0, 17).map(trick => trick.winner)).toEqual(Array(17).fill(taker));
    const score = scoreRound(taker, contract, state.tricks, dog, [], true);
    expect(score.slam).toBe(800);
    expect(state.tricks[17]?.winner).toBe(taker);
    expect(state.tricks[17]?.plays).toContainEqual({ player: taker, card: 'excuse' });
    expect(score.bouts).toBe(3);
    expect(score.takerHalfPoints).toBe(182);
    expect(score.defenseHalfPoints).toBe(0);
    expect(score.scores.reduce((sum, value) => sum + value, 0)).toBe(0);
    expect(calculateScore(state)).toEqual(score);
});

it('arrondit l’écart vers le haut et applique les quatre objectifs et multiplicateurs', () => {
    expect([81, 82, 83].map(points => contractScore(points, 2, 'petite').base)).toEqual([-52, 50, 52]);
    expect([112, 102, 82, 72].map((points, bouts) => contractScore(points, bouts, 'petite').target))
        .toEqual([112, 102, 82, 72]);
    expect(contractScore(82, 2, 'garde').base).toBe(100);
    expect(contractScore(82, 2, 'garde-sans').base).toBe(200);
    expect(contractScore(82, 2, 'garde-contre').base).toBe(300);
    expect(scoreRound(0, 'garde-sans', emptyTricks(1), ['atout:21'], [], false).takerHalfPoints).toBe(9);
    expect(scoreRound(0, 'garde-contre', emptyTricks(1), ['atout:21'], [], false).defenseHalfPoints).toBe(9);
});

it('attribue Petit au bout, poignée et chelem au camp prévu, et répartit à somme nulle', () => {
    const slam = emptyTricks(0);
    const defense = emptyTricks(1);
    slam[17]!.plays = [{ player: 0, card: 'excuse' }];
    slam[16]!.plays = [{ player: 1, card: 'atout:1' }];
    defense[17]!.plays = [{ player: 0, card: 'atout:1' }];
    expect(petitBonus(slam, 0, 'garde-sans')).toBe(80);
    expect(petitBonus(defense, 0, 'garde-contre')).toBe(-120);
    expect(petitBonus(emptyTricks(0), 0, 'garde')).toBe(0);
    expect(slamBonus(slam, 0, true)).toBe(800);
    expect(slamBonus(slam, 0, false)).toBe(400);
    expect(slamBonus(defense, 0, false)).toBe(-400);
    expect(slamBonus(defense, 0, true)).toBe(-800);
    defense[0]!.winner = 0;
    expect(slamBonus(defense, 0, true)).toBe(-400);
    expect(slamBonus(defense, 0, false)).toBe(0);
    const handfuls = [{ player: 1 as const, size: 10 as const, cards: [] }];
    const won = scoreRound(0, 'garde', slam, deck.filter(card => card !== 'excuse' && card !== 'atout:1'), handfuls, true);
    const lost = scoreRound(0, 'garde', defense, [], handfuls, false);
    expect([won.handful, lost.handful]).toEqual([40, -40]);
    expect(won.scores).toEqual([3 * won.total, -won.total, -won.total, -won.total]);
    expect(lost.scores.reduce((a, b) => a + b, 0)).toBe(0);
});

it('valide la configuration et conserve le PRNG immuable, y compris au rejet d’un tirage', () => {
    for (const rounds of [0, -1, 1.5, Infinity]) expect(() => createGame({ players: 4, seed: '', rounds })).toThrow(RangeError);
    expect(() => createGame({ players: 4, dealer: 4, seed: '' })).toThrow(RangeError);
    for (const max of [0, 0.1, 0x100000001]) expect(() => randomInt(max, seedToState(''))).toThrow(RangeError);
    const rng = seedToState('rejet');
    const snapshot = [...rng];
    const max = 0x80000001;
    let sample = nextUint32(rng);
    while (sample[0] >= max) sample = nextUint32(sample[1]);
    expect(randomInt(max, rng)).toEqual(sample);
    expect(rng).toEqual(snapshot);
});
