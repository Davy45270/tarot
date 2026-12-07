import { legalBids, multipliers, takesDog, type Bid, type Contract } from './bidding.js';
import { legalCalls, openingCards, revealedPartner } from './calling.js';
import { campOf } from './camps.js';
import { deck, isTrump, suits, type Card } from './cards.js';
import { deal, dealV03, hasPetitSec } from './dealing.js';
import { isLegalDiscard, legalDiscards } from './discard.js';
import type { GameEvent } from './events.js';
import { seedToState, type RngState } from './rng.js';
import { isLegalHandful, legalCards, legalHandfuls, resolveTrick, type Handful, type HandfulSize, type Play, type Trick } from './rules.js';
import { scoreRound, type RoundScore } from './scoring.js';
import { isPlayerCount, nextSeat, variant, type PlayerCount, type PlayerId, type Seat } from './variants.js';

export type Rounds = number | 'libre';

export type RulesVersion = '0.3' | '0.4';

export interface GameConfig<Players extends PlayerCount = PlayerCount> {
    players: Players;
    seed: string;
    dealer?: PlayerId;
    rounds?: Rounds;
    rulesVersion?: RulesVersion;
}

export type Action =
    | { type: 'finish'; player: 0 }
    | { type: 'bid'; player: PlayerId; bid: Bid }
    | { type: 'call'; player: PlayerId; card: Card }
    | { type: 'discard'; player: PlayerId; cards: Card[] }
    | { type: 'slam'; player: PlayerId; announce: boolean }
    | { type: 'handful'; player: PlayerId; cards: Card[] }
    | ({ type: 'play' } & Play);

type Phase = 'bidding' | 'call' | 'discard' | 'slam' | 'playing' | 'completed';

export interface GameState<Players extends PlayerCount = 4> {
    version: 2;
    rulesVersion: RulesVersion;
    players: Players;
    seed: string;
    rng: RngState;
    rounds: Rounds;
    completed: number;
    dealer: PlayerId;
    attempt: number;
    phase: Phase;
    turn: Seat<Players> | null;
    hands: Card[][];
    dog: Card[];
    discard: Card[];
    bids: number;
    contract: Contract | null;
    taker: PlayerId | null;
    calledCard: Card | null;
    partner: PlayerId | null;
    announced: boolean;
    handfuls: Handful[];
    currentTrick: Play[];
    tricks: Trick[];
    scores: number[];
    lastScore: RoundScore | null;
    journal: GameEvent[];
}

function startRound(state: GameState<PlayerCount>, events: GameEvent[], initialDealer: PlayerId): GameState<PlayerCount> {
    let dealer = initialDealer;
    let { rng, attempt } = state;
    for (;;) {
        const distribution = state.rulesVersion === '0.3' ? dealV03(rng, dealer) : deal(rng, dealer, state.players);
        rng = distribution.rng;
        attempt++;
        const { hands, dog } = distribution;
        events.push({ type: 'RoundStarted', attempt, dealer }, { type: 'CardsDealt', hands, dog });
        if (!hands.some(hasPetitSec)) {
            return {
                ...state, rng, dealer, attempt, phase: 'bidding', turn: nextSeat(dealer, state.players),
                hands, dog, discard: [], bids: 0, contract: null, taker: null,
                calledCard: null, partner: null, announced: false, handfuls: [], currentTrick: [], tricks: []
            };
        }
        events.push({ type: 'RoundCancelled', reason: 'petit-sec' });
        dealer = nextSeat(dealer, state.players);
    }
}

export function createGame<Players extends PlayerCount>(config: GameConfig<Players>): GameState<Players> {
    const { seed, players, dealer = 0, rounds = 1, rulesVersion = '0.4' } = config;
    if (!isPlayerCount(players) || !variant(players).seats.some(seat => seat === dealer)
        || (rounds === 'libre' ? rulesVersion === '0.3' : !Number.isSafeInteger(rounds) || rounds < 1)
        || (rulesVersion === '0.3' && players !== 4)) {
        throw new RangeError('Configuration de partie invalide');
    }
    const journal: GameEvent[] = [{ type: 'GameCreated', players, rounds }];
    const state: GameState<Players> = {
        version: 2, rulesVersion, players, seed, rng: seedToState(seed), rounds, completed: 0, dealer, attempt: 0,
        phase: 'bidding', turn: null, hands: [], dog: [], discard: [], bids: 0, contract: null,
        taker: null, calledCard: null, partner: null, announced: false, handfuls: [], currentTrick: [], tricks: [],
        scores: variant(players).seats.map(() => 0), lastScore: null, journal
    };
    return startRound(state, journal, dealer) as GameState<Players>;
}

const canDeclare = (state: GameState<PlayerCount>, player: PlayerId): boolean =>
    state.hands[player]!.length === variant(state.players).handSize && !state.handfuls.some(handful => handful.player === player);

function discardedHandfulTrumps(state: GameState<PlayerCount>, player: PlayerId): Card[] {
    if (state.rulesVersion === '0.3' || player !== state.taker) return [];
    const hand = state.hands[player]!;
    if (!suits.every(suit => hand.includes(`${suit}:14`))) return [];
    const trumps = state.discard.filter(isTrump);
    return hand.filter(isTrump).length + trumps.length >= variant(state.players).handfulSizes[2] ? trumps : [];
}

function canFinish(state: GameState<PlayerCount>, player: PlayerId): boolean {
    return player === 0 && state.rounds === 'libre' && state.phase !== 'completed';
}

export function getLegalActions(state: GameState<PlayerCount>, player: PlayerId): Action[] {
    const actions = getNonDiscardActions(state, player);
    if (state.phase !== 'discard' || player !== state.turn) return actions;
    return legalDiscards(state.hands[player]!, variant(state.players).dogSize)
        .map<Action>(cards => ({ type: 'discard', player, cards })).concat(actions);
}

export function getNonDiscardActions(state: GameState<PlayerCount>, player: PlayerId): Action[] {
    const actions = turnActions(state, player);
    if (canFinish(state, player)) actions.push({ type: 'finish', player: 0 });
    return actions;
}

function turnActions(state: GameState<PlayerCount>, player: PlayerId): Action[] {
    if (player !== state.turn) return [];
    const hand = state.hands[player]!;
    switch (state.phase) {
        case 'bidding':
            return legalBids(state.contract).map(bid => ({ type: 'bid', player, bid }));
        case 'call':
            return legalCalls(hand).map(card => ({ type: 'call', player, card }));
        case 'discard':
            return [];
        case 'slam':
            return [false, true].map(announce => ({ type: 'slam', player, announce }));
        case 'playing': {
            const plays: Action[] = legalPlays(state, player).map(card => ({ type: 'play', player, card }));
            return canDeclare(state, player)
                ? plays.concat(legalHandfuls(hand, state.players, discardedHandfulTrumps(state, player)).map(cards => ({ type: 'handful', player, cards })))
                : plays;
        }
        case 'completed':
            return [];
    }
}

function bidAction(state: GameState<PlayerCount>, action: Extract<Action, { type: 'bid' }>, events: GameEvent[]): GameState<PlayerCount> | undefined {
    if (state.phase !== 'bidding' || !legalBids(state.contract).includes(action.bid)) return undefined;
    const { player, bid } = action;
    events.push({ type: 'BidSubmitted', player, bid });
    const bids = state.bids + 1;
    const contract = bid === 'pass' ? state.contract : bid;
    const taker = bid === 'pass' ? state.taker : player;
    const next = { ...state, bids, contract, taker, turn: nextSeat(player, state.players) };
    if (bids < state.players) return next;
    if (contract === null) {
        events.push({ type: 'RoundCancelled', reason: 'tous-passent' });
        return startRound(next, events, nextSeat(state.dealer, state.players));
    }
    events.push({ type: 'ContractSelected', player: taker!, contract });
    if (state.players === 5) return { ...next, phase: 'call', turn: taker };
    return prepareDog(next, events);
}

function prepareDog(state: GameState<PlayerCount>, events: GameEvent[]): GameState<PlayerCount> {
    const { taker, contract, dog } = state;
    if (!takesDog(contract!)) return { ...state, phase: 'slam', turn: taker };
    events.push({ type: 'DogRevealed', cards: dog });
    const hands = state.hands.map((hand, seat) => seat === taker ? [...hand, ...dog] : hand);
    return { ...state, hands, dog: [], phase: 'discard', turn: taker };
}

/** Avant la révélation, la légalité ne doit pas confirmer un partenaire caché. */
function reserveExcuse(state: GameState<PlayerCount>, player: PlayerId): boolean {
    if (state.rulesVersion === '0.3' || !state.announced || state.tricks.length === variant(state.players).handSize - 1) return false;
    const called = state.calledCard;
    const partner = revealedPartner(state);
    if (!called || partner !== undefined) {
        return campOf(state, player) === 'attack'
            && state.tricks.every(trick => campOf(state, trick.winner) === 'attack');
    }

    const winners = new Set(state.tricks.map(trick => trick.winner).filter(winner => winner !== state.taker));
    if (player !== state.taker) return state.hands[player]!.includes(called)
        && [...winners].every(winner => winner === player);
    // Le preneur peut encore avoir un partenaire si un seul autre siège a remporté des plis.
    const knownSolo = state.hands[player]!.includes(called) || state.discard.includes(called);
    return winners.size <= (knownSolo ? 0 : 1);
}

function legalPlays(state: GameState<PlayerCount>, player: PlayerId): readonly Card[] {
    const hand = state.hands[player]!;
    const playable = reserveExcuse(state, player) && hand.length > 1
        ? hand.filter(card => card !== 'excuse') : hand;
    return openingCards(state, legalCards(playable, state.currentTrick));
}

function playAction(state: GameState<PlayerCount>, action: Extract<Action, { type: 'play' }>, events: GameEvent[]): GameState<PlayerCount> | undefined {
    const { player, card } = action;
    if (state.phase !== 'playing' || !legalPlays(state, player).includes(card)) return undefined;
    const hands = state.hands.map((hand, seat) => seat === player ? hand.filter(item => item !== card) : hand);
    const currentTrick = [...state.currentTrick, { player, card }];
    events.push({ type: 'CardPlayed', player, card });
    const next = { ...state, hands, currentTrick, turn: nextSeat(player, state.players) };
    if (currentTrick.length < state.players) return next;
    const trick = resolveTrick(currentTrick, state.tricks, state);
    const tricks = [...state.tricks, trick];
    events.push({ type: 'TrickCompleted', ...trick });
    const closed = { ...next, tricks, currentTrick: [], turn: trick.winner };
    if (tricks.length < variant(state.players).handSize) return closed;

    const context = { players: state.players, taker: state.taker!, partner: state.partner };
    const score = scoreRound(context, state.contract!, tricks, [...state.dog, ...state.discard], state.handfuls, state.announced, state.rulesVersion);
    const scores = state.scores.map((value, seat) => value + score.scores[seat]!);
    const completed = state.completed + 1;
    events.push({ type: 'RoundScored', score });
    const scored = { ...closed, scores, completed, lastScore: score };
    if (state.rounds === 'libre' || completed < state.rounds) return startRound(scored, events, nextSeat(state.dealer, state.players));
    events.push({ type: 'GameCompleted', scores });
    return { ...scored, phase: 'completed', turn: null };
}

function transition(state: GameState<PlayerCount>, action: Action, events: GameEvent[]): GameState<PlayerCount> | undefined {
    const { player } = action;
    if (action.type === 'finish') {
        if (!canFinish(state, player)) return undefined;
        events.push({ type: 'GameCompleted', scores: [...state.scores] });
        return { ...state, phase: 'completed', turn: null };
    }
    if (player !== state.turn) return undefined;
    switch (action.type) {
        case 'bid':
            return bidAction(state, action, events);
        case 'call': {
            if (state.phase !== 'call' || !legalCalls(state.hands[player]!).includes(action.card)) return undefined;
            const partner = variant(5).seats.find(seat => seat !== player && state.hands[seat]!.includes(action.card)) ?? null;
            events.push({ type: 'PartnerCardCalled', player, card: action.card });
            return prepareDog({ ...state, partner, calledCard: action.card }, events);
        }
        case 'discard': {
            if (state.phase !== 'discard' || !isLegalDiscard(state.hands[player]!, action.cards, variant(state.players).dogSize)) return undefined;
            const discard = [...action.cards];
            const hands = state.hands.map((hand, seat) => seat === player ? hand.filter(card => !discard.includes(card)) : hand);
            events.push({ type: 'DiscardValidated', player, trumps: discard.filter(isTrump) });
            return { ...state, discard, hands, phase: 'slam' };
        }
        case 'slam': {
            if (state.phase !== 'slam') return undefined;
            if (action.announce) events.push({ type: 'SlamDeclared', player });
            return {
                ...state, phase: 'playing', announced: action.announce,
                turn: action.announce ? player : nextSeat(state.dealer, state.players)
            };
        }
        case 'handful': {
            if (state.phase !== 'playing' || !canDeclare(state, player)
                || !isLegalHandful(state.hands[player]!, action.cards, state.players, discardedHandfulTrumps(state, player))) return undefined;
            const handful = { player, cards: [...action.cards], size: action.cards.length as HandfulSize };
            events.push({ type: 'HandfulDeclared', ...handful });
            return { ...state, handfuls: [...state.handfuls, handful] };
        }
        case 'play':
            return playAction(state, action, events);
    }
}

export type ActionResult<Players extends PlayerCount = 4> = { ok: true; state: GameState<Players>; events: GameEvent[] } | { ok: false; error: string };

const cardIds = new Set<string>(deck);

function isCard(value: unknown): value is Card {
    return typeof value === 'string' && cardIds.has(value);
}

function readAction(input: unknown, players: PlayerCount): Action | undefined {
    try {
        if (typeof input !== 'object' || input === null || !('type' in input) || !('player' in input)) return;
        const { type, player } = input;
        if (!variant(players).seats.some(seat => seat === player)) return;
        const seat = player as PlayerId;
        switch (type) {
            case 'finish':
                return seat === 0 ? { type, player: seat } : undefined;
            case 'bid': {
                const bid = 'bid' in input ? input.bid : undefined;
                if (typeof bid === 'string' && (bid === 'pass' || Object.hasOwn(multipliers, bid))) {
                    return { type, player: seat, bid: bid as Bid };
                }
                return;
            }
            case 'call':
            case 'play': {
                const card = 'card' in input ? input.card : undefined;
                return isCard(card) ? { type, player: seat, card } : undefined;
            }
            case 'slam': {
                const announce = 'announce' in input ? input.announce : undefined;
                return typeof announce === 'boolean' ? { type, player: seat, announce } : undefined;
            }
            case 'discard':
            case 'handful': {
                const cards = 'cards' in input ? input.cards : undefined;
                if (!Array.isArray(cards)) return;
                const length = cards.length;
                if (!Number.isInteger(length) || length < 0 || length > deck.length) return;
                const validated: Card[] = [];
                for (let index = 0; index < length; index++) {
                    const card: unknown = cards[index];
                    if (!isCard(card)) return;
                    validated.push(card);
                }
                return { type, player: seat, cards: validated };
            }
            default:
                return;
        }
    } catch {
        // Une propriété fournie par l'appelant peut elle-même lever à la lecture.
        return undefined;
    }
}

export function applyAction<Players extends PlayerCount>(state: GameState<Players>, input: unknown): ActionResult<Players> {
    const action = readAction(input, state.players);
    if (!action) return { ok: false, error: 'Action illégale' };
    const events: GameEvent[] = [];
    const next = transition(state, action, events);
    if (!next) return { ok: false, error: 'Action illégale' };
    return { ok: true, state: { ...next, journal: [...state.journal, ...events] } as GameState<Players>, events };
}

export const calculateScore = (state: GameState<PlayerCount>): RoundScore | undefined => state.lastScore ?? undefined;
