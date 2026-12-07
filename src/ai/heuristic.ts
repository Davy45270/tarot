import type { PlayerCount } from '../engine/variants.js';
import { halfPoints, isKing, isTrump, rankOf, suits, suitOf, type Card } from '../engine/cards.js';
import type { Action, PlayerId, PlayerView } from '../engine/index.js';
import { resolveTrick } from '../engine/rules.js';
import { nextSeat, variant } from '../engine/variants.js';
import { leadColor, readKnowledge } from './knowledge.js';


export function handValue(hand: readonly Card[]): number {
    const trumps = hand.filter(isTrump);
    let value = trumps.length * 2 + Math.max(0, trumps.length - 5) * 2;
    value += trumps.filter(card => rankOf(card) >= 16).length * 2;
    if (hand.includes('atout:21')) value += 9;
    if (hand.includes('excuse')) value += 8;
    if (hand.includes('atout:1')) value += trumps.length >= 5 ? 7 : -4;
    if (trumps.length + Number(hand.includes('excuse')) >= 10) value += 3;
    for (const suit of suits) {
        const cards = hand.filter(card => suitOf(card) === suit);
        if (cards.some(isKing)) value += 6;
        if (cards.includes(`${suit}:13`)) value += cards.some(isKing) ? 4 : 2;
        if (trumps.length >= 4 && cards.length <= 1) value += cards.length === 0 ? 4 : 2;
    }
    return hand.length ? value * 18 / hand.length : value;
}

type DiscardAction = Extract<Action, { type: 'discard' }>;

interface DiscardCandidate {
    value: number;
    indices: number[];
}

function betterDiscard(candidate: DiscardCandidate, previous: DiscardCandidate): boolean {
    if (candidate.value !== previous.value) return candidate.value > previous.value;
    // À valeur égale, garder le premier écart dans l'ordre de la main.
    const difference = candidate.indices.findIndex((index, offset) => index !== previous.indices[offset]);
    return difference >= 0 && candidate.indices[difference]! < previous.indices[difference]!;
}

export function discard(view: PlayerView<PlayerCount>): DiscardAction {
    const options = view.discardOptions;
    if (!options?.count) throw new RangeError('Aucun écart légal');
    const { required, pool, choose } = options;
    if (pool.some(isTrump)) {
        // Toutes les cartes ordinaires sont imposées. Seuls les atouts de plus petit rang maximisent la valeur.
        const smallest = new Set([...pool].sort((a, b) => rankOf(a) - rankOf(b)).slice(0, choose));
        return { type: 'discard', player: view.player, cards: [...required, ...pool.filter(card => smallest.has(card))] };
    }

    // Calcul en vingtièmes pour comparer exactement les sommes et les bonus.
    let best: (DiscardCandidate | undefined)[] = [{ value: 0, indices: [] }];
    for (const suit of suits) {
        const cards = view.hand.filter(card => suitOf(card) === suit);
        const king = cards.some(isKing);
        const ranked = pool.flatMap((card, index) => suitOf(card) !== suit ? [] : [{
            index, value: rankOf(card) === 13 && king ? -160 : halfPoints(card) * 40 - rankOf(card)
        }]).sort((a, b) => b.value - a.value || a.index - b.index);
        const next: typeof best = [];
        let sum = 0;
        const indices: number[] = [];
        // Pour une taille donnée, le bonus de coupe est fixe et les meilleures cartes forment un préfixe.
        for (let size = 0; size <= Math.min(choose, ranked.length); size++) {
            if (size > 0) {
                const card = ranked[size - 1]!;
                sum += card.value;
                indices.push(card.index);
            }
            const value = sum + (size > 0 && size === cards.length ? (35 - size) * 20 : 0);
            for (let used = 0; used <= choose - size; used++) {
                const prefix = best[used];
                if (!prefix) continue;
                const candidate = { value: prefix.value + value, indices: [...prefix.indices, ...indices].sort((a, b) => a - b) };
                const previous = next[used + size];
                if (!previous || betterDiscard(candidate, previous)) next[used + size] = candidate;
            }
        }
        best = next;
    }
    return { type: 'discard', player: view.player, cards: best[choose]!.indices.map(index => pool[index]!) };
}

type PlayAction = Extract<Action, { type: 'play' }>;

export function play(view: PlayerView<PlayerCount>, plays: PlayAction[], knowledge = readKnowledge(view)): PlayAction {
    const { player, taker, currentTrick, hand } = view;
    const { handSize, seats } = variant(view.players);
    const color = leadColor(currentTrick);
    const after: PlayerId[] = [];
    let seat = nextSeat(player, view.players);
    for (let count = currentTrick.length + 1; count < seats.length; count++) {
        after.push(seat);
        seat = nextSeat(seat, view.players);
    }
    const threats = after.filter(seat => knowledge.relation(seat) !== 'ally');
    const couldHold = (seat: PlayerId, card: Card) => {
        const owner = knowledge.revealed.get(card);
        return (owner === undefined || owner === seat) && !knowledge.voids[seat]!.has(suitOf(card));
    };
    const couldTrump = (seat: PlayerId, above: number) =>
        knowledge.opponentsTrumps.some(card => rankOf(card) > above && couldHold(seat, card));
    const isLast = knowledge.completedTricks === handSize - 1;
    const winningSeat = color ? resolveTrick(currentTrick, [], taker!).winner : undefined;
    const allyWinning = winningSeat !== undefined && knowledge.relation(winningSeat) === 'ally';
    const prize = currentTrick.reduce((total, { card }) => total + (card === 'excuse' ? 1 : halfPoints(card)), 0);
    const petit = hand.includes('atout:1');
    const hunt = knowledge.ownCamp === 'defense' && taker !== null && !petit && knowledge.petitInPlay && couldHold(taker, 'atout:1')
        && (knowledge.revealed.get('atout:1') === taker
            || (hand.filter(isTrump).length >= 5 && !knowledge.revealed.has('atout:1')));
    const drawTrumps = knowledge.ownCamp === 'defense' && taker !== null && couldTrump(taker, 0)
        && knowledge.opponentsTrumps.length <= 6 && hand.some(card => isTrump(card) && knowledge.masters.has(card));

    let best = -Infinity;
    let chosen = plays[0]!;
    for (const action of plays) {
        const { card } = action;
        let value: number;
        if (card === 'excuse') {
            value = isLast ? 0 : hand.length === 2 ? 80 : allyWinning ? -6 : color ? 3 : -12;
        } else {
            const suit = suitOf(card);
            const rank = rankOf(card);
            const trump = isTrump(card);
            const follows = !color || color === suit;
            const wins = resolveTrick([...currentTrick, action], [], taker!).winner === player;
            const requested = color ?? suit;
            const outside = knowledge.outside(requested);
            const vulnerable = wins && threats.some(seat => {
                if (trump) return couldTrump(seat, rank);
                if (outside.some(card => rankOf(card) > rank && couldHold(seat, card))) return true;
                return couldTrump(seat, 0) && (knowledge.voids[seat]!.has(suit)
                    || outside.filter(card => couldHold(seat, card)).length < after.length);
            });
            const sure = wins && !vulnerable;
            const points = halfPoints(card);
            value = -points - rank * (trump ? 0.44 : 0.13);
            if (wins) {
                value += sure ? 10 + prize * 0.85 + points : 3 + prize * 0.2;
                if (allyWinning) value -= sure ? 7 : 6;
                if (!color && !trump && knowledge.masters.has(card)) value += vulnerable ? 1 : 7;
                if (!color && !trump && !vulnerable && isKing(card)) value += 3;
            } else if (allyWinning && !follows && !trump) {
                const winnerCard = currentTrick.find(play => play.player === winningSeat)!.card;
                const threatened = threats.some(seat => isTrump(winnerCard)
                    ? couldTrump(seat, rankOf(winnerCard))
                    : couldTrump(seat, 0) || outside.some(card => rankOf(card) > rankOf(winnerCard) && couldHold(seat, card)));
                if (!threatened) value += 3 * points;
            }
            if (!color && trump) {
                if (hunt || drawTrumps) value += 11;
                else if (knowledge.ownCamp === 'attack' && !petit && knowledge.masters.has(card) && hand.filter(isTrump).length >= 5) value += 8;
                else value -= 3;
            }
            if (card === 'atout:1') {
                if (isLast && (sure || allyWinning)) value += 80;
                else if (sure) value += knowledge.opponentsTrumps.length === 0 && hand.length > 1 ? -14 : 16;
                else if (allyWinning && after.length === 0) value += 10;
                else value -= 50;
            }
        }
        if (value > best) {
            best = value;
            chosen = action;
        }
    }
    return chosen;
}

export { beginnerErrorPercent, chooseAmateur, chooseBeginner } from './policy.js';
