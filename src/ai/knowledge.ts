import type { PlayerCount } from '../engine/variants.js';
import { deck, isBout, isKing, isTrump, suitOf, suits, type Card } from '../engine/cards.js';
import type { PlayerId, PlayerView } from '../engine/index.js';
import type { Play } from '../engine/rules.js';
import { variant } from '../engine/variants.js';

type Color = ReturnType<typeof suitOf>;
const trumps = deck.filter(isTrump);
const colors = [...suits, 'atout'] as const;
const cardsByColor = colors.map(color => deck.filter(card => suitOf(card) === color).reverse());

export function leadColor(plays: readonly Play[]): Color | undefined {
    const lead = plays.find(play => play.card !== 'excuse');
    return lead && suitOf(lead.card);
}

export function roundEvents(view: PlayerView<PlayerCount>) {
    for (let index = view.journal.length - 1; index >= 0; index--) {
        if (view.journal[index]!.type === 'RoundStarted') return view.journal.slice(index + 1);
    }
    return [];
}

export function readKnowledge(view: PlayerView<PlayerCount>) {
    const played = new Set<Card>();
    const discarded = new Set<Card>();
    const revealed = new Map<Card, PlayerId>();
    const voids = variant(view.players).seats.map(() => new Set<Color>());
    const exposedDog: Card[] = [];
    let initialHand: readonly Card[] = [];
    const ownPlays = new Set<Card>();
    let calledCard: Card | undefined;
    let completedTricks = 0;
    let requested: Color | undefined;

    for (const event of roundEvents(view)) {
        switch (event.type) {
            case 'CardsDealt':
                initialHand = event.hand;
                break;
            case 'DogRevealed':
                exposedDog.push(...event.cards);
                break;
            case 'PartnerCardCalled':
                calledCard = event.card;
                break;
            case 'DiscardValidated':
                for (const card of event.trumps) discarded.add(card);
                break;
            case 'HandfulDeclared':
                for (const card of event.cards) revealed.set(card, event.player);
                break;
            case 'CardPlayed': {
                played.add(event.card);
                if (event.player === view.player) ownPlays.add(event.card);
                if (event.card === 'excuse') break;
                const color = suitOf(event.card);
                requested ??= color;
                if (color !== requested) {
                    voids[event.player]!.add(requested);
                    if (color !== 'atout') voids[event.player]!.add('atout');
                }
                break;
            }
            case 'TrickCompleted':
                completedTricks++;
                requested = undefined;
                break;
        }
    }

    // Les atouts du chien sont jouables chez le preneur, sauf ceux montrés à l'écart.
    // Ses cartes ordinaires peuvent encore être à l'écart.
    for (const card of exposedDog) {
        if (view.taker !== null && (isTrump(card) || card === 'excuse' || isKing(card))) {
            revealed.set(card, view.taker);
        }
    }
    const unavailable = new Set([...played, ...discarded]);
    const hand = new Set(view.hand);
    const ownCall = calledCard !== undefined && (hand.has(calledCard) || ownPlays.has(calledCard));
    const partner = view.partner !== undefined ? view.partner
        : view.players !== 5 || (calledCard !== undefined && exposedDog.includes(calledCard)) ? null
        : ownCall ? (view.player === view.taker ? null : view.player) : undefined;
    const ownCamp = view.player === view.taker || view.player === partner ? 'attack' : 'defense';
    const relation = (seat: PlayerId): 'ally' | 'enemy' | 'unknown' => {
        if (seat === view.player) return 'ally';
        if (seat === view.taker || seat === partner) return ownCamp === 'attack' ? 'ally' : 'enemy';
        if (partner === undefined) return 'unknown';
        return ownCamp === 'attack' ? 'enemy' : 'ally';
    };
    if (view.player === view.taker && view.phase === 'playing' && exposedDog.length) {
        for (const card of [...initialHand, ...exposedDog]) {
            if (!hand.has(card) && !ownPlays.has(card)) unavailable.add(card);
        }
    }
    const remainingTrumps = trumps.filter(card => !unavailable.has(card));
    const opponentsTrumps = remainingTrumps.filter(card => !hand.has(card));
    const masters = new Set<Card>();
    const outsideByColor = cardsByColor.map(cards => cards.filter(card => !unavailable.has(card) && !hand.has(card)));
    for (const cards of cardsByColor) {
        for (const card of cards) {
            if (unavailable.has(card)) continue;
            if (!hand.has(card)) break;
            masters.add(card);
        }
    }
    return {
        played, fallenBouts: [...played].filter(isBout), voids, revealed, completedTricks, relation, ownCamp,
        petitInPlay: !unavailable.has('atout:1'), remainingTrumps, opponentsTrumps, masters,
        outside: (color: Color): readonly Card[] => color === 'excuse' ? [] : outsideByColor[colors.indexOf(color)]!
    };
}
