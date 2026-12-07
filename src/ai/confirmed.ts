import { multipliers } from '../engine/bidding.js';
import { campOf } from '../engine/camps.js';
import { deck, halfPoints, isBout, isTrump, rankOf, suitOf, type Card } from '../engine/cards.js';
import type { Action, GameState } from '../engine/index.js';
import { resolveTrick } from '../engine/rules.js';
import { contractScore } from '../engine/scoring.js';
import { variant, type PlayerCount, type PlayerId } from '../engine/variants.js';
import { play } from './heuristic.js';
import { leadColor, readKnowledge } from './knowledge.js';
import { policy, withoutDiagnostics, type Choose, type DiagnosticChoose } from './policy.js';
import { createSampler } from './sampling.js';
import { compareActions, rollout, searchStop } from './search.js';

const confirmedHeuristic: typeof play = (view, plays) => {
    const { hand, player, players, currentTrick, taker } = view;
    const knowledge = readKnowledge(view);
    const color = leadColor(currentTrick);
    const remaining = Array.from({ length: players - currentTrick.length - 1 }, (_, index) =>
        variant(players).seats[(player + index + 1) % players]!);
    const opponents = remaining.filter(seat => knowledge.relation(seat) !== 'ally');
    const couldHold = (seat: PlayerId, card: (typeof hand)[number]) => {
        const owner = knowledge.revealed.get(card);
        return (owner === undefined || owner === seat) && !knowledge.voids[seat]!.has(suitOf(card));
    };
    const couldBeat = (seat: PlayerId, winner: (typeof hand)[number], requested = suitOf(winner)) => {
        if (isTrump(winner)) {
            return knowledge.opponentsTrumps.some(card => rankOf(card) > rankOf(winner) && couldHold(seat, card));
        }
        const outside = knowledge.outside(requested);
        const possible = outside.filter(card => couldHold(seat, card));
        return possible.some(card => rankOf(card) > rankOf(winner))
            || (possible.length < remaining.length && knowledge.opponentsTrumps.some(card => couldHold(seat, card)));
    };

    if (color) {
        const winner = resolveTrick(currentTrick, [], taker!).winner;
        const winningCard = currentTrick.find(entry => entry.player === winner)!.card;
        if (knowledge.relation(winner) === 'ally' && !opponents.some(seat => couldBeat(seat, winningCard, color))) {
            const ducks = plays.filter(action => action.card !== 'excuse'
                && resolveTrick([...currentTrick, action], [], taker!).winner === winner);
            const loaded = ducks.reduce<(typeof ducks)[number] | undefined>((best, action) =>
                !best || halfPoints(action.card) > halfPoints(best.card) ? action : best, undefined);
            if (loaded && halfPoints(loaded.card) > 1 && (loaded.card !== 'atout:1' || hand.length <= 3
                || knowledge.opponentsTrumps.length > 0)) return loaded;
            if (ducks.length) return play(view, ducks, knowledge);
            const excuse = plays.find(action => action.card === 'excuse');
            if (excuse && isTrump(winningCard) && hand.length > 1) return excuse;
        }
        const petit = plays.find(action => action.card === 'atout:1');
        if (petit && knowledge.ownCamp === 'attack' && hand.filter(isTrump).length <= 3
            && resolveTrick([...currentTrick, petit], [], taker!).winner === player
            && !opponents.some(seat => couldBeat(seat, petit.card))) return petit;
    } else {
        const trumps = hand.filter(isTrump);
        if (knowledge.ownCamp === 'defense' && taker !== null && !hand.includes('atout:1')
            && knowledge.petitInPlay && couldHold(taker, 'atout:1') && trumps.length >= 5) {
            const master = plays.find(action => isTrump(action.card) && knowledge.masters.has(action.card));
            if (master) return master;
        }
        const knownCut = plays.some(({ card }) => !isTrump(card) && card !== 'excuse'
            && opponents.some(seat => knowledge.voids[seat]!.has(suitOf(card))
                && knowledge.opponentsTrumps.some(trump => couldHold(seat, trump))));
        if (knownCut) {
            const safeLeads = plays.filter(({ card }) => card !== 'atout:1' && knowledge.masters.has(card)
                && !opponents.some(seat => couldBeat(seat, card)));
            if (safeLeads.length) return play(view, safeLeads, knowledge);
        }
    }
    return play(view, plays, knowledge);
};

export const chooseConfirmedHeuristic = withoutDiagnostics(policy({ playCards: confirmedHeuristic }));

const cardValues = new Map(deck.map(card => [card, {
    points: halfPoints(card), trump: isTrump(card) ? rankOf(card) : 0
}]));
const boutTargets = Array.from({ length: 4 }, (_, bouts) => contractScore(0, bouts, 'petite').target);

function positionValue(state: GameState<PlayerCount>, player: Action['player']) {
    const sign = campOf(state, player) === 'attack' ? 1 : -1;
    // Le contrat est le même pour tous les tirages de la décision.
    if (state.lastScore) return sign * state.lastScore.total / multipliers[state.lastScore.contract];
    let balance = 0;
    let bouts = 0;
    function credit(card: Card, attack: boolean) {
        balance += (attack ? 1 : -1) * cardValues.get(card)!.points;
        if (attack && isBout(card)) bouts++;
    }
    for (const card of [...state.dog, ...state.discard]) credit(card, state.contract !== 'garde-contre');
    for (const trick of state.tricks) {
        const attackWins = campOf(state, trick.winner) === 'attack';
        for (const { card, player: owner } of trick.plays) {
            const toAttack = card === 'excuse' ? campOf(state, owner) === 'attack' : attackWins;
            credit(card, toAttack);
            if (card === 'excuse' && toAttack !== attackWins) balance += attackWins ? 2 : -2;
        }
    }

    const remainingTrumps = Array<number>(22).fill(0);
    let attackTrumps = 0;
    let defenseTrumps = 0;
    let petitTrumps = 0;
    let petitCamp = 0;
    for (const seat of variant(state.players).seats) {
        const attack = campOf(state, seat) === 'attack';
        const hand = state.hands[seat]!;
        let trumps = 0;
        for (const card of hand) {
            if (card === 'excuse' || card === 'atout:21') credit(card, attack);
            const rank = cardValues.get(card)!.trump;
            if (rank) {
                remainingTrumps[rank] = attack ? 1 : -1;
                trumps++;
            }
        }
        if (attack) attackTrumps += trumps;
        else defenseTrumps += trumps;
        if (hand.includes('atout:1')) {
            petitTrumps = trumps;
            petitCamp = attack ? 1 : -1;
        }
    }

    let topCamp = 0;
    let masters = 0;
    for (let rank = 21; rank > 0; rank--) {
        const camp = remainingTrumps[rank];
        if (!camp) continue;
        if (topCamp && camp !== topCamp) break;
        topCamp = camp;
        if (rank > 1) masters++;
    }
    // Une suite maîtresse permet de prendre des points, mais elle ne garantit pas
    // que chaque atout gagnera un pli distinct.
    balance += topCamp * Math.min(12, 3 * masters);
    function projectedScore(addBout: number, cardBalance: number) {
        // Les demi-points encore disputés sont répartis à parts égales.
        const margin = (182 + balance + cardBalance) / 2 - boutTargets[bouts + addBout]!;
        // Au-delà de l'horizon, une marge provisoire ne tranche pas le contrat.
        return margin + 50 * Math.max(-1, Math.min(1, margin / 24));
    }
    if (!petitCamp) return sign * projectedScore(0, 0);

    const oppositeTrumps = petitCamp === 1 ? defenseTrumps : attackTrumps;
    const keepPetit = oppositeTrumps === 0 ? 1 : Math.min(0.95, 0.5 + 0.12 * (petitTrumps - 1));
    const attackPetit = petitCamp === 1 ? keepPetit : 1 - keepPetit;
    const auBout = oppositeTrumps === 0 && petitTrumps >= 2 ? 10 * petitCamp : 0;
    return sign * (attackPetit * projectedScore(1, 9) + (1 - attackPetit) * projectedScore(0, -9) + auBout);
}

const rolloutPolicy: Choose = (view, rng) => {
    const [only] = view.legalActions;
    return view.legalActions.length === 1 && only?.type === 'play' && rng !== undefined
        ? [only, rng] : chooseConfirmedHeuristic(view, rng);
};

export const confirmedPolicy: DiagnosticChoose = (view, memory, budget) => {
    const [fallback, rng] = chooseConfirmedHeuristic(view, memory);
    if (fallback.type !== 'play') return [fallback, rng, false];
    const candidates = [fallback, ...view.legalActions.filter(action => action.type === 'play' && action !== fallback)];
    if (candidates.length < 2) return [fallback, rng, false];
    const stop = searchStop(budget);
    if (stop()) return [fallback, rng, false];

    const draw = createSampler(view);
    const horizon = view.hand.length <= 6 ? view.hand.length : view.players === 3 ? 5 : 4;
    return compareActions(candidates, rng, rng, (state, stop) => [...draw(state, stop), 1],
        (sample, action) => rollout(sample, action, rolloutPolicy, stop, state =>
            state.lastScore || state.tricks.length >= sample.tricks.length + horizon
                ? positionValue(state, action.player) : undefined),
        budget ? 32 : 1, stop);
};
export const chooseConfirmed = withoutDiagnostics(confirmedPolicy);
