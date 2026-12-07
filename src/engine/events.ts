import type { Rounds } from './game.js';
import type { Bid, Contract } from './bidding.js';
import type { Card } from './cards.js';
import type { Handful, Play, Trick } from './rules.js';
import type { RoundScore } from './scoring.js';
import type { PlayerCount, PlayerId } from './variants.js';

type CardsDealt = { type: 'CardsDealt'; hands: Card[][]; dog: Card[] };
export type Cancellation = 'petit-sec' | 'tous-passent';
export type GameEvent = CardsDealt
    | { type: 'GameCreated'; players: PlayerCount; rounds: Rounds }
    | { type: 'RoundStarted'; attempt: number; dealer: PlayerId }
    | { type: 'BidSubmitted'; player: PlayerId; bid: Bid }
    | { type: 'ContractSelected'; player: PlayerId; contract: Contract }
    | { type: 'PartnerCardCalled'; player: PlayerId; card: Card }
    | { type: 'DogRevealed'; cards: Card[] }
    | { type: 'DiscardValidated'; player: PlayerId; trumps: Card[] }
    | ({ type: 'HandfulDeclared' } & Handful)
    | { type: 'SlamDeclared'; player: PlayerId }
    | ({ type: 'CardPlayed' } & Play)
    | ({ type: 'TrickCompleted' } & Trick)
    | { type: 'RoundScored'; score: RoundScore }
    | { type: 'RoundCancelled'; reason: Cancellation }
    | { type: 'GameCompleted'; scores: number[] };
