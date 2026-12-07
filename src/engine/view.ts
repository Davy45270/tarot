import { revealedPartner } from './calling.js';
import type { Card } from './cards.js';
import { discardOptions, type DiscardOptions } from './discard.js';
import type { GameEvent } from './events.js';
import { getNonDiscardActions, type Action, type GameState, type Rounds } from './game.js';
import type { Play } from './rules.js';
import { variant, type HandfulThreshold, type PlayerCount, type PlayerId, type Seat } from './variants.js';

type PublicEvent = Exclude<GameEvent, { type: 'CardsDealt' }>;
type ProjectEvent<Event, Players extends PlayerCount> =
    Event extends { type: 'TrickCompleted' } ? Omit<Event, 'winner' | 'plays'> & {
        winner: Seat<Players>; plays: (Play & { player: Seat<Players> })[];
    } : Event extends { type: 'RoundScored'; score: infer Score } ? Omit<Event, 'score'> & {
        score: Score & { taker: Seat<Players> };
    } : Event extends { type: 'HandfulDeclared' } ? Event & {
        player: Seat<Players>; size: HandfulThreshold<Players>;
    } : Event extends { player: PlayerId } ? Event & { player: Seat<Players> } : Event;

type PlayerEvent<Players extends PlayerCount> = ProjectEvent<PublicEvent, Players> | { type: 'CardsDealt'; hand: Card[] };

export interface PlayerView<Players extends PlayerCount = 4> {
    version: GameState['version'];
    rulesVersion: GameState['rulesVersion'];
    players: Players;
    partner?: Seat<Players> | null;
    player: Seat<Players>;
    attempt: number;
    rounds: Rounds;
    completed: number;
    dealer: PlayerId;
    phase: GameState['phase'];
    turn: Seat<Players> | null;
    hand: Card[];
    currentTrick: (Play & { player: Seat<Players> })[];
    contract: GameState['contract'];
    taker: Seat<Players> | null;
    scores: number[];
    journal: PlayerEvent<Players>[];
    legalActions: Action[];
    discardOptions?: DiscardOptions;
}

export function getPlayerView<Players extends PlayerCount>(state: GameState<Players>, player: PlayerId): PlayerView<Players>;
export function getPlayerView(state: GameState<PlayerCount>, player: PlayerId): PlayerView<PlayerCount> {
    if (!variant(state.players).seats.some(seat => seat === player)) throw new RangeError('Siège invalide');
    const { version, rulesVersion, players, attempt, rounds, completed, dealer, phase, turn, contract, taker, scores, currentTrick } = state;
    const partner = revealedPartner(state);
    return {
        version, rulesVersion, players, player, attempt, rounds, completed, dealer, phase, turn, contract, taker, scores, currentTrick,
        ...(partner !== undefined && { partner }),
        hand: state.hands[player]!,
        journal: state.journal.map(event => event.type === 'CardsDealt'
            ? { type: 'CardsDealt', hand: event.hands[player]! }
            : event),
        legalActions: getNonDiscardActions(state, player),
        ...(phase === 'discard' && player === turn && {
            discardOptions: discardOptions(state.hands[player]!, variant(players).dogSize)
        })
    };
}
