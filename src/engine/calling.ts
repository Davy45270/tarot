import { suitOf, suits, type Card } from './cards.js';
import type { GameState } from './game.js';
import { variant, type PlayerCount, type PlayerId } from './variants.js';

export function legalCalls(hand: readonly Card[]): Card[] {
    const kings = suits.map((suit): Card => `${suit}:14`);
    const queens = suits.map((suit): Card => `${suit}:13`);
    if (!kings.every(card => hand.includes(card))) return kings;
    if (!queens.every(card => hand.includes(card))) return [...kings, ...queens];
    const knights = suits.map((suit): Card => `${suit}:12`);
    const calls = [...kings, ...queens, ...knights];
    return knights.every(card => hand.includes(card))
        ? [...calls, ...suits.map((suit): Card => `${suit}:11`)]
        : calls;
}

export function revealedPartner(state: GameState<PlayerCount>): PlayerId | null | undefined {
    if (!state.calledCard) return undefined;
    if (state.phase === 'completed' && state.tricks.length === variant(state.players).handSize) return state.partner;
    const played = state.currentTrick.some(play => play.card === state.calledCard)
        || state.tricks.some(trick => trick.plays.some(play => play.card === state.calledCard));
    return played ? state.partner : undefined;
}

export function openingCards(state: GameState<PlayerCount>, cards: readonly Card[]): readonly Card[] {
    const { calledCard, tricks, currentTrick } = state;
    if (!calledCard || tricks.length || currentTrick.length) return cards;
    const allowed = cards.filter(card => card === calledCard || suitOf(card) !== suitOf(calledCard));
    return allowed.length ? allowed : cards;
}
