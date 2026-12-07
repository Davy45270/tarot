import { discardAt } from '../src/engine/discard.js';
import type { PlayerCount } from '../src/engine/variants.js';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { multipliers, type Contract } from '../src/engine/bidding.js';
import { deck, halfPoints, isKing, isTrump, suitOf, type Card } from '../src/engine/cards.js';
import { applyAction, calculateScore, getPlayerView, replay,
    type Action, type GameEvent, type GameState, type PlayerView } from '../src/engine/index.js';
import { randomInt, seedToState, type RngState } from '../src/engine/rng.js';
import { nextSeat } from '../src/engine/variants.js';

export function createReport(seed: string, rounds: number, players: PlayerCount = 4) {
    return {
        seed, rounds, completed: 0,
        ...(players === 5 && { attack: { solo: 0, partnered: 0 } }),
        cancelled: { petitSec: 0, tousPassent: 0 },
        contracts: { petite: 0, garde: 0, 'garde-sans': 0, 'garde-contre': 0 } satisfies Record<Contract, number>,
        violations: { cardsLost: 0, duplicates: 0, illegalAccepted: 0, blocked: 0,
            pointsNot91: 0, scoreSumNonZero: 0, replayMismatch: 0 },
        durationMs: 0, engineMsP50: 0, engineMsMax: 0
    };
}

export type Report = ReturnType<typeof createReport>;

function inspectCards(cards: readonly Card[], report: Report): void {
    const present = new Set(cards);
    if (cards.length !== deck.length || deck.some(card => !present.has(card))) report.violations.cardsLost++;
    if (present.size !== cards.length) report.violations.duplicates++;
    if (cards.reduce((sum, card) => sum + halfPoints(card), 0) !== 182) report.violations.pointsNot91++;
}

function inspectEvents(events: readonly GameEvent[], report: Report): void {
    for (const event of events) {
        if (event.type === 'CardsDealt') inspectCards([...event.hands.flat(), ...event.dog], report);
        if (event.type === 'RoundCancelled') report.cancelled[event.reason === 'petit-sec' ? 'petitSec' : 'tousPassent']++;
        if (event.type === 'ContractSelected') report.contracts[event.contract]++;
    }
}

/** Génère des contre-exemples ciblés et une action hors tour toujours disponible. */
export function illegalProbe(view: PlayerView<PlayerCount>, rng: RngState): [Action, RngState] {
    const { player, hand, discardOptions } = view;
    const candidates: Action[] = [{ type: 'bid', player: nextSeat(player, view.players), bid: 'pass' }];
    if (view.phase === 'call') candidates.push({ type: 'call', player, card: 'atout:1' });
    if (view.phase === 'playing') {
        const lead = view.currentTrick.find(play => play.card !== 'excuse');
        const other = deck.find(card => !hand.includes(card))!;
        candidates.push({ type: 'play', player, card: other });
        if (lead) {
            const suit = suitOf(lead.card);
            if (hand.some(card => suitOf(card) === suit)) {
                for (const card of hand) {
                    if (card !== 'excuse' && suitOf(card) !== suit) candidates.push({ type: 'play', player, card });
                }
            }
        }
    }
    if (view.phase === 'bidding' && view.contract !== null) {
        const contracts = Object.keys(multipliers) as Contract[];
        for (const bid of contracts) {
            if (multipliers[bid] <= multipliers[view.contract]) candidates.push({ type: 'bid', player, bid });
        }
    }
    if (discardOptions?.count) {
        const legal = discardAt(discardOptions, 0);
        const cards = legal.slice(1);
        const king = hand.find(isKing);
        if (king) candidates.push({ type: 'discard', player, cards: [...cards, king] });
        const trump = hand.find(card => isTrump(card) && !legal.includes(card));
        if (trump && legal.every(card => !isTrump(card))) {
            candidates.push({ type: 'discard', player, cards: [...cards, trump] });
        }
        candidates.push({ type: 'discard', player, cards: [...cards, cards[0]!] });
    }
    const [index, next] = randomInt(candidates.length, rng);
    return [candidates[index]!, next];
}

export function runDeal<Players extends PlayerCount>(initial: GameState<Players>, report: Report, decide: (view: PlayerView<Players>) => Action | undefined,
    timings: number[], fixedDeal = false, apply = applyAction): GameState<Players> {
    const roundSeed = initial.seed;
    let state = initial;
    let probes = seedToState(JSON.stringify(['sondes', roundSeed]));
    const actions: Action[] = [];
    inspectEvents(initial.journal, report);
    while (state.turn !== null) {
        const tick = performance.now();
        const player = state.turn;
        const view = getPlayerView(state, player);
        const viewMs = performance.now() - tick;
        const action = decide(view);
        if (!action) {
            report.violations.blocked++;
            break;
        }
        const [illegal, probeNext] = illegalProbe(view, probes);
        probes = probeNext;
        const validationTick = performance.now();
        if (apply(state, illegal).ok) report.violations.illegalAccepted++;
        const result = apply(state, action);
        timings.push(viewMs + performance.now() - validationTick);
        if (!result.ok) {
            report.violations.blocked++;
            break;
        }
        actions.push(action);
        state = result.state;
        const cancellation = fixedDeal ? result.events.findIndex(event => event.type === 'RoundCancelled') : -1;
        if (cancellation >= 0) {
            inspectEvents(result.events.slice(0, cancellation + 1), report);
            break;
        }
        inspectEvents(result.events, report);
    }
    report.completed += state.completed;
    const score = calculateScore(state);
    if (score) {
        if (report.attack) report.attack[score.partner === null ? 'solo' : 'partnered']++;
        const played = state.tricks.flatMap(trick => trick.plays.map(play => play.card));
        inspectCards([...played, ...state.discard, ...state.dog], report);
        if (score.takerHalfPoints + score.defenseHalfPoints !== 182) report.violations.pointsNot91++;
        if (score.scores.reduce((sum, points) => sum + points, 0) !== 0
            || state.scores.reduce((sum, points) => sum + points, 0) !== 0) report.violations.scoreSumNonZero++;
    }
    try {
        if (!isDeepStrictEqual(replay(initial, actions), state)) report.violations.replayMismatch++;
    } catch {
        report.violations.replayMismatch++;
    }
    return state;
}
