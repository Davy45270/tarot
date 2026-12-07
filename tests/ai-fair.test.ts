import { expect, it } from 'vitest';
import { chooseAmateur, chooseBeginner } from '../src/ai/heuristic.js';
import { availableAiLevels } from '../src/ai/levels.js';
import { chooseConfirmed } from '../src/ai/confirmed.js';
import { chooseMaster } from '../src/ai/master.js';
import { chooseExpert } from '../src/ai/expert.js';
import { readKnowledge } from '../src/ai/knowledge.js';
import { suits, suitOf } from '../src/engine/cards.js';
import { createGame, getPlayerView, replay, applyAction, type GameState, type Action } from '../src/engine/index.js';
import { seedToState } from '../src/engine/rng.js';
import { variant, type PlayerCount } from '../src/engine/variants.js';

function budget() {
    let ticks = 0;
    return { deadline: 600, now: () => ticks++ };
}

function replayDistribution(initial: GameState<PlayerCount>, hands: GameState['hands'], dog: GameState['dog'], prefix: Action[]) {
    const journal = initial.journal.map(event => event.type === 'CardsDealt' && event.hands === initial.hands
        ? { ...event, hands, dog } : event);
    return replay({ ...initial, hands, dog, journal }, prefix);
}

function changeHiddenCards(initial: GameState<PlayerCount>, state: GameState<PlayerCount>, prefix: Action[]) {
    const view = getPlayerView(state, state.turn!);
    const { revealed } = readKnowledge(view);
    const opponents = variant(state.players).seats.filter(seat => seat !== view.player);
    for (const [index, first] of opponents.entries()) {
        for (const second of opponents.slice(index + 1)) {
            for (const suit of suits) {
                const a = state.hands[first]!.find(card => suitOf(card) === suit && !revealed.has(card));
                const b = state.hands[second]!.find(card => suitOf(card) === suit && !revealed.has(card));
                const dog = initial.dog.find(card => suitOf(card) === suit);
                if (!a || !b || !dog || (state.calledCard && [a, b, dog].includes(state.calledCard))) continue;
                // Permutation de cartes de même couleur, encore cachées. Le rejeu garantit la légalité du préfixe.
                const hands = initial.hands.map((hand, seat) =>
                    hand.map(card => seat === first && card === a ? b : seat === second && card === b ? dog : card));
                const reserve = initial.dog.map(card => card === dog ? a : card);
                return replayDistribution(initial, hands, reserve, prefix);
            }
        }
    }
}

// Cette vérification est compilée par tsc.
export function checkPolicyTypes(state: GameState): void {
    // @ts-expect-error Le moteur complet contient des cartes privées.
    chooseAmateur(state);
    // @ts-expect-error Le moteur complet contient des cartes privées.
    chooseBeginner(state);
    // @ts-expect-error Le moteur complet contient des cartes privées.
    chooseConfirmed(state);
    // @ts-expect-error Expert ne reçoit que la projection et sa mémoire.
    chooseExpert(state);
    // @ts-expect-error Maître reçoit également la vue du joueur.
    chooseMaster(state);
}

it.each([[3, 120], [4, 240], [5, 120]] as const)(
    'T10 Préserve la vue et les décisions à %i joueurs sur %i positions avec mains et chien cachés permutés', (players, target) => {
        let checked = 0;
        for (let index = 0; index < 120 && checked < target; index++) {
            const initial = createGame({ players, seed: `équité-${index}` });
            let state = initial;
            const prefix: Action[] = [];
            while (state.turn !== null && checked < target) {
                const player = state.turn;
                const view = getPlayerView(state, player);
                const stride = 8;
                if (prefix.length % stride === index % stride) {
                    const other = changeHiddenCards(initial, state, prefix);
                    if (other) {
                        const hiddenChanges = variant(players).seats.filter(seat => seat !== player
                            && state.hands[seat]!.some(card => !other.hands[seat]!.includes(card)));
                        expect(hiddenChanges).toHaveLength(2);
                        expect(other.dog).not.toEqual(state.dog);
                        expect(other.hands.map(hand => hand.length)).toEqual(state.hands.map(hand => hand.length));
                        const secondView = getPlayerView(other, player);
                        expect(secondView).toEqual(view);
                        const memory = seedToState(`décision-${checked}`);
                        for (const level of availableAiLevels) {
                            const choose = level.create();
                            expect(choose(secondView, memory, budget())).toEqual(choose(view, memory, budget()));
                        }
                        checked++;
                    }
                }
                const action = view.legalActions.find(action => action.type === 'bid' && action.bid === 'garde-sans')
                    ?? (state.phase === 'bidding' ? view.legalActions[0]! : chooseAmateur(view)[0]);
                const result = applyAction(state, action);
                if (!result.ok) throw new Error(result.error);
                state = result.state;
                prefix.push(action);
            }
        }
        expect(checked).toBe(target);
    });

it('T10 Préserve la vue et les décisions quand la carte appelée change de détenteur caché sur 120 positions', () => {
    let checked = 0;
    for (let index = 0; index < 240 && checked < 120; index++) {
        const initial = createGame({ players: 5, seed: `équité-appel-${index}` });
        let state = initial;
        const prefix: Action[] = [];
        while (state.turn !== null && checked < 120 && state.tricks.length === 0) {
            const player = state.turn;
            const view = getPlayerView(state, player);
            const { calledCard, partner } = state;
            if (state.phase === 'playing' && calledCard && partner !== null && player !== partner
                && view.partner === undefined) {
                const alternate = variant(5).seats.filter(seat => seat !== player && seat !== partner && seat !== state.taker)
                    .map(seat => ({
                        seat, card: state.hands[seat]!.find(card => suitOf(card) === suitOf(calledCard))
                    })).find(entry => entry.card !== undefined);
                if (alternate) {
                    const hands = initial.hands.map((hand, seat) => hand.map(card =>
                        seat === partner && card === calledCard ? alternate.card!
                            : seat === alternate.seat && card === alternate.card ? calledCard : card));
                    const other = replayDistribution(initial, hands, initial.dog, prefix);
                    expect(other.partner).toBe(alternate.seat);
                    const secondView = getPlayerView(other, player);
                    expect(secondView).toEqual(view);
                    const memory = seedToState(`appel caché-${checked}`);
                    for (const level of availableAiLevels) {
                        const choose = level.create();
                        expect(choose(secondView, memory, budget())).toEqual(choose(view, memory, budget()));
                    }
                    checked++;
                }
            }
            const action = view.legalActions.find(action => action.type === 'bid' && action.bid === 'garde-sans')
                ?? (state.phase === 'bidding' ? view.legalActions[0]! : chooseAmateur(view)[0]);
            const result = applyAction(state, action);
            if (!result.ok) throw new Error(result.error);
            state = result.state;
            prefix.push(action);
        }
    }
    expect(checked).toBe(120);
});
