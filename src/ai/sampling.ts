import { deck, isBout, isKing, isTrump, rankOf, suitOf, suits, type Card } from '../engine/cards.js';
import { hasPetitSec } from '../engine/dealing.js';
import { applyAction, type Action, type GameState } from '../engine/game.js';
import { randomInt, shuffle, type RngState } from '../engine/rng.js';
import { nextSeat, variant, type PlayerCount } from '../engine/variants.js';
import type { PlayerView } from '../engine/view.js';
import { readKnowledge, roundEvents } from './knowledge.js';

const maxSearchNodes = 1024;
const maxReplays = 16;
const colors = [...suits, 'atout', 'excuse'];
const neverStop = () => false;

type Sample = GameState<PlayerCount>;
type Draw = (rng: RngState, stop?: () => boolean) => [Sample | undefined, RngState];

interface Candidate {
    card: Card;
    seats: number[];
    color: number;
}

/** Prépare les contraintes d'une vue, réutilisées entre les tirages d'une décision. */
export function createSampler(view: PlayerView<PlayerCount>): Draw {
    const { handSize, dogSize, seats } = variant(view.players);
    const reserve = view.players;
    const journal = roundEvents(view);
    const dealt = journal.find(event => event.type === 'CardsDealt')?.hand ?? [];
    const dog = journal.find(event => event.type === 'DogRevealed')?.cards;
    const publicDiscard = journal.find(event => event.type === 'DiscardValidated')?.trumps;
    const called = journal.find(event => event.type === 'PartnerCardCalled')?.card;
    const { voids, revealed } = readKnowledge(view);
    const played = seats.map((): Card[] => []);
    const actions: Action[] = [];
    const trumpCeiling = seats.map(() => 21);
    const opening = new Map<number, ReturnType<typeof suitOf>>();
    const shownTrumps = new Map<number, readonly Card[]>();
    let highest = 0;
    let firstCard = true;
    let discardIndex: number | undefined;
    for (const event of journal) {
        switch (event.type) {
            case 'BidSubmitted':
                actions.push({ type: 'bid', player: event.player, bid: event.bid });
                break;
            case 'PartnerCardCalled':
                actions.push({ type: 'call', player: event.player, card: event.card });
                break;
            case 'DiscardValidated':
                discardIndex = actions.length;
                break;
            case 'SlamDeclared':
                actions.push({ type: 'slam', player: event.player, announce: true });
                break;
            case 'HandfulDeclared':
                if (event.cards.includes('excuse')) shownTrumps.set(event.player, event.cards);
                actions.push({ type: 'handful', player: event.player, cards: event.cards });
                break;
            case 'CardPlayed': {
                const { card, player } = event;
                played[player]!.push(card);
                actions.push({ type: 'play', player, card });
                if (firstCard && called && card !== called && suitOf(card) === suitOf(called)) {
                    opening.set(player, suitOf(card));
                }
                if (isTrump(card)) {
                    const rank = rankOf(card);
                    if (rank < highest) trumpCeiling[player] = Math.min(trumpCeiling[player]!, highest);
                    highest = Math.max(highest, rank);
                }
                firstCard = false;
                break;
            }
            case 'TrickCompleted':
                highest = 0;
                break;
        }
    }

    const remaining = [...seats.map(seat => handSize - played[seat]!.length), dogSize];
    if (dog && !publicDiscard) {
        remaining[view.taker!]! += dogSize;
        remaining[reserve] = 0;
    }
    const fixed = new Map<Card, number>();
    for (const card of publicDiscard ?? []) fixed.set(card, reserve);
    for (const [card, seat] of revealed) if (!fixed.has(card)) fixed.set(card, seat);
    for (const card of view.hand) fixed.set(card, view.player);
    for (const seat of seats) for (const card of played[seat]!) fixed.set(card, seat);

    const knownTakerCards = view.player === view.taker && dog ? new Set([...dealt, ...dog]) : undefined;
    if (knownTakerCards && publicDiscard) {
        for (const card of knownTakerCards) if (!fixed.has(card)) fixed.set(card, reserve);
    }
    const playedSet = new Set(played.flat());
    const dogSet = new Set(dog);
    const hands = seats.map((): Card[] => []);
    const setAside: Card[] = [];
    for (const [card, seat] of fixed) {
        if (playedSet.has(card)) continue;
        (seat === reserve ? setAside : hands[seat]!).push(card);
        remaining[seat]!--;
    }

    const unknown: Candidate[] = [];
    for (const card of deck) {
        if (fixed.has(card)) continue;
        const color = suitOf(card);
        const requiredForCall = called !== undefined && color !== 'atout' && rankOf(card) > rankOf(called);
        const owners: number[] = [];
        for (const seat of seats) {
            if (seat === view.player || !remaining[seat] || voids[seat]!.has(color)) continue;
            if (dogSet.has(card) && seat !== view.taker) continue;
            if (requiredForCall && seat !== view.taker) continue;
            const openingColor = opening.get(seat);
            if (openingColor && (color !== openingColor || card === called)) continue;
            const shown = shownTrumps.get(seat);
            if (isTrump(card) && (rankOf(card) > trumpCeiling[seat]! || (shown && !shown.includes(card)))) continue;
            if (seat === view.taker && publicDiscard?.length && !isTrump(card) && !isKing(card) && !isBout(card)) continue;
            owners.push(seat);
        }
        // Un chien masqué peut contenir toute carte encore inconnue. Après l'écart,
        // ses atouts écartés sont déjà publics et seules les cartes ordinaires restent à placer.

        if (remaining[reserve] && (!requiredForCall || publicDiscard)
            && (!publicDiscard || (!isTrump(card) && !isKing(card) && !isBout(card)))) owners.push(reserve);
        unknown.push({ card, seats: owners, color: colors.indexOf(color) });
    }

    const firstPlay = actions.findIndex(action => action.type === 'play' || action.type === 'handful');
    if ((firstPlay >= 0 || view.phase === 'playing') && !actions.some(action => action.type === 'slam')) {
        actions.splice(firstPlay < 0 ? actions.length : firstPlay, 0, { type: 'slam', player: view.taker!, announce: false });
    }

    function reconstruct(assigned: Card[][], aside: Card[], rng: RngState, stop: () => boolean): Sample | undefined {
        const originalDog = dog ?? aside;
        const originalHands = assigned.map((hand, seat) => {
            if (seat === view.player) return dealt;
            const cards = [...hand, ...played[seat]!];
            return dog && seat === view.taker
                ? cards.concat(aside).filter(card => !dogSet.has(card))
                : cards;
        });
        if (originalHands.some(hand => hand.length !== handSize || hasPetitSec(hand))) return;
        let state: Sample = {
            version: view.version, rulesVersion: view.rulesVersion, players: view.players, seed: '', rng,
            // La simulation s'arrête sur le score de cette donne.
            rounds: view.completed + 1, completed: view.completed, dealer: view.dealer, attempt: view.attempt,
            phase: 'bidding', turn: nextSeat(view.dealer, view.players), hands: originalHands, dog: originalDog,
            discard: [], bids: 0, contract: null, taker: null, calledCard: null, partner: null, announced: false,
            handfuls: [], currentTrick: [], tricks: [], scores: view.scores, lastScore: null,
            journal: [
                { type: 'RoundStarted', dealer: view.dealer, attempt: view.attempt },
                { type: 'CardsDealt', hands: originalHands, dog: originalDog }
            ]
        };
        const prefix = [...actions];
        if (discardIndex !== undefined) prefix.splice(discardIndex, 0, { type: 'discard', player: view.taker!, cards: aside });
        for (const action of prefix) {
            if (stop()) return;
            const result = applyAction(state, action);
            if (!result.ok) return;
            state = result.state;
        }
        if (state.phase !== view.phase || state.turn !== view.turn || state.contract !== view.contract || state.taker !== view.taker
            || (view.partner !== undefined && view.partner !== state.partner)) return;
        return state;
    }

    return (rng, stop = neverStop) => {
        if (stop() || remaining.some(count => count < 0)
            || remaining.reduce((sum, count) => sum + count, 0) !== unknown.length) return [undefined, rng];

        // Place d'abord les cartes les plus contraintes, par couleur à contrainte égale.
        // Le PRNG mélange les cartes de chaque groupe et pondère les sièges par leur capacité.
        const [cards, next] = shuffle(unknown, rng);
        rng = next;
        cards.sort((a, b) => a.seats.length - b.seats.length || a.color - b.color);
        const available = remaining.map((_, seat) => cards.filter(({ seats }) => seats.includes(seat)).length);
        const capacity = [...remaining];
        const assigned = hands.map(hand => [...hand]);
        const aside = [...setAside];
        const buckets = [...assigned, aside];
        let nodes = 0;
        let replays = 0;
        function assign(index: number): Sample | undefined {
            if (++nodes > maxSearchNodes || replays >= maxReplays || stop()) return;
            if (capacity.some((count, seat) => count > available[seat]!)) return;
            if (index === cards.length) {
                replays++;
                return reconstruct(assigned, aside, rng, stop);
            }
            const { card, seats } = cards[index]!;
            const options = seats.filter(seat => capacity[seat]! > 0);
            let slots = options.reduce((total, seat) => total + capacity[seat]!, 0);
            for (const seat of seats) available[seat]!--;
            while (options.length && nodes < maxSearchNodes && replays < maxReplays && !stop()) {
                // Sans autre contrainte, chaque place libre a la même chance de recevoir la carte.
                const [draw, next] = randomInt(slots, rng);
                rng = next;
                let ticket = draw;
                const choice = options.findIndex(seat => {
                    ticket -= capacity[seat]!;
                    return ticket < 0;
                });
                const seat = options.splice(choice, 1)[0]!;
                slots -= capacity[seat]!;
                capacity[seat]!--;
                buckets[seat]!.push(card);
                const result = assign(index + 1);
                if (result) return result;
                buckets[seat]!.pop();
                capacity[seat]!++;
            }
            for (const seat of seats) available[seat]!++;
        }
        const sample = assign(0);
        return [sample, rng];
    };
}
