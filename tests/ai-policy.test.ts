import { expect, it } from 'vitest';
import { policies } from '../simulator/policies.js';
import { chooseAmateur, chooseBeginner, handValue } from '../src/ai/heuristic.js';
import { bidThresholds } from '../src/ai/policy.js';
import { multipliers, type Contract } from '../src/engine/bidding.js';
import type { Card } from '../src/engine/cards.js';
import { applyAction, createGame, getPlayerView, type Action } from '../src/engine/index.js';
import { randomInt, seedToState } from '../src/engine/rng.js';
import { chooseAmateurV02 } from './fixtures/policy-v02.js';

function* positions(): Generator<[number, ReturnType<typeof getPlayerView>]> {
    let index = 0;
    for (let deal = 0; ; deal++) {
        let state = createGame({ players: 4, seed: JSON.stringify(['diagnostic', deal]) });
        while (state.turn !== null) {
            const view = getPlayerView(state, state.turn);
            yield [index++, view];
            const result = applyAction(state, chooseAmateurV02(view)[0]);
            if (!result.ok) throw new Error(result.error);
            state = result.state;
        }
    }
}

it('reproduit les décisions et les états PRNG de l’amateur V0.2 sur 200 positions hors enchères', () => {
    const phases = new Set<string>();
    let checked = 0;
    for (const [index, view] of positions()) {
        if (view.phase === 'bidding') continue;
        const memory = seedToState(JSON.stringify(['compatibilité', index]));
        phases.add(view.phase);
        expect(chooseAmateur(view, memory)).toEqual(chooseAmateurV02(view, memory));
        expect(chooseAmateur(view)).toEqual(chooseAmateurV02(view));
        if (++checked === 200) break;
    }
    expect(phases).toEqual(new Set(['discard', 'slam', 'playing']));
});

it('tire les enchères du débutant dans [−6, +6] autour des seuils de l’amateur', () => {
    const contracts = Object.keys(multipliers) as Contract[];
    const draws = new Set<number>();
    let higher = 0;
    let lower = 0;
    for (const [index, view] of positions()) {
        if (index >= 500) break;
        if (view.phase !== 'bidding') continue;
        const descending = [...view.legalActions].reverse();
        const expectedBid = (strength: number) => descending.find(action =>
            action.type === 'bid' && action.bid !== 'pass' && strength >= bidThresholds[4][contracts.indexOf(action.bid)]!)
            ?? view.legalActions[0]!;
        const strength = handValue(view.hand);
        const baseline = expectedBid(strength);
        expect(chooseAmateur(view)[0]).toEqual(baseline);
        for (let trial = 0; trial < 16; trial++) {
            const memory = seedToState(JSON.stringify(['bruit', index, trial]));
            const [draw, next] = randomInt(13, memory);
            const [action, actualNext] = chooseBeginner(view, memory);
            expect(action).toEqual(expectedBid(strength + draw - 6));
            expect(actualNext).toEqual(next);
            expect(policies.debutant(view, memory)).toEqual([action, next, false]);
            draws.add(draw);
            if (action !== baseline) {
                if (draw > 6) higher++;
                if (draw < 6) lower++;
            }
        }
    }
    expect(draws.size).toBe(13);
    expect(higher).toBeGreaterThan(0);
    expect(lower).toBeGreaterThan(0);
});

it('préserve les enchères historiques et isole les variantes de diagnostic', () => {
    for (const [index, view] of positions()) {
        if (index === 200) break;
        const memory = seedToState(JSON.stringify(['ablations', index]));
        const amateur = policies.amateur(view, memory);
        const penalized = policies['amateur-penalite'](view, memory);
        const randomPlay = policies['aleatoire-jeu'](view, memory);
        expect(policies['amateur-v02'](view, memory)).toEqual([...chooseAmateurV02(view, memory), false]);
        expect(policies['debutant-sans-erreur'](view, memory)).toEqual(penalized);
        if (amateur[0].type === 'bid') {
            expect(policies['amateur-erreurs'](view, memory)).toEqual(amateur);
        } else {
            expect(penalized).toEqual(amateur);
            expect(policies['amateur-erreurs'](view, memory)).toEqual(policies.debutant(view, memory));
        }
        if (amateur[0].type === 'play' && view.legalActions.length > 1) {
            const [draw, next] = randomInt(view.legalActions.length, memory);
            expect(randomPlay).toEqual([view.legalActions[draw], next, false]);
        } else {
            expect(randomPlay).toEqual(amateur);
        }
    }
});

it('décide sans aléa en amateur et réserve environ 30 % de tirages au débutant', () => {
    let eligible = 0;
    let amateurErrors = 0;
    let beginnerErrors = 0;
    for (const [index, view] of positions()) {
        const first = seedToState(JSON.stringify(['première graine', index]));
        const second = seedToState(JSON.stringify(['deuxième graine', index]));
        if (index < 300) expect(chooseAmateur(view, first)[0]).toEqual(chooseAmateur(view, second)[0]);
        const [action, , amateurError] = policies.amateur(view, first);
        amateurErrors += Number(amateurError);
        if (action.type === 'play' && view.legalActions.length > 1) {
            eligible++;
            const [beginnerAction, next, error] = policies.debutant(view, first);
            expect(chooseBeginner(view, first)).toEqual([beginnerAction, next]);
            beginnerErrors += Number(error);
            if (eligible === 300) break;
        }
    }
    expect(amateurErrors).toBe(0);
    expect(beginnerErrors / eligible).toBeGreaterThanOrEqual(0.25);
    expect(beginnerErrors / eligible).toBeLessThanOrEqual(0.35);
});

it('I03 Normalise la force par la taille de main et conserve les seuils historiques à quatre', () => {
    const hand: Card[] = [
        'atout:5', 'atout:6', 'atout:7', 'pique:14', 'pique:2', 'pique:3',
        'coeur:1', 'coeur:2', 'coeur:3', 'carreau:1', 'carreau:2', 'carreau:3', 'trefle:1', 'trefle:2', 'trefle:3'
    ];
    const middle = hand.concat('pique:4', 'coeur:4', 'carreau:4');
    const long = middle.concat('pique:5', 'coeur:5', 'carreau:5', 'trefle:5', 'trefle:4', 'trefle:6');
    expect(handValue(middle)).toBe(12);
    expect(handValue(hand)).toBeCloseTo(12 * 18 / 15);
    expect(handValue(long)).toBeCloseTo(12 * 18 / 24);
    expect(bidThresholds[4]).toEqual([34, 41, 57, 70]);
    expect(new Set(Object.values(bidThresholds).map(limits => limits.join('/'))).size).toBe(3);
});

it.each([3, 5] as const)('I03 Utilise les seuils de la variante à %i joueurs pour les deux niveaux', players => {
    const contracts = Object.keys(multipliers) as Contract[];
    for (let index = 0; index < 120; index++) {
        const seed = `seuils-${players}-${index}`;
        const state = createGame({ players, seed });
        const view = getPlayerView(state, state.turn!);
        const memory = seedToState(seed);
        const [draw] = randomInt(13, memory);
        const strength = handValue(view.hand);
        const descending = [...view.legalActions].reverse();
        const expectedBid = (note: number) => descending.find(action =>
            action.type === 'bid' && action.bid !== 'pass'
            && note >= bidThresholds[players][contracts.indexOf(action.bid)]!) ?? view.legalActions[0]!;
        expect(chooseAmateur(view, memory)[0]).toEqual(expectedBid(strength));
        expect(chooseBeginner(view, memory)[0]).toEqual(expectedBid(strength + draw - 6));
    }
});

it('Écarte la fin libre des décisions et des tirages de toutes les politiques', () => {
    const state = createGame({ players: 4, seed: 'politiques libres', rounds: 'libre', dealer: 3 });
    const view = getPlayerView(state, 0);
    const ordinary = { ...view, legalActions: view.legalActions.filter(action => action.type !== 'finish') };
    expect(view.legalActions).toContainEqual({ type: 'finish', player: 0 });
    for (const choose of Object.values(policies)) {
        for (let index = 0; index < 32; index++) {
            const rng = seedToState(String(index));
            expect(choose(view, rng)).toEqual(choose(ordinary, rng));
        }
    }
});

it('Écarte la fin libre des décisions et des tirages pendant le jeu de la carte', () => {
    let state = createGame({ players: 4, seed: 'politiques libres', rounds: 'libre', dealer: 3 });
    const opening: Action[] = [
        { type: 'bid', player: 0, bid: 'garde-contre' },
        { type: 'bid', player: 1, bid: 'pass' },
        { type: 'bid', player: 2, bid: 'pass' },
        { type: 'bid', player: 3, bid: 'pass' },
        { type: 'slam', player: 0, announce: false }
    ];
    for (const action of opening) {
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(result.error);
        state = result.state;
    }

    expect(state.phase).toBe('playing');
    expect(state.turn).toBe(0);
    const view = getPlayerView(state, 0);
    expect(view.legalActions).toContainEqual({ type: 'finish', player: 0 });
    expect(view.legalActions.filter(action => action.type === 'play').length).toBeGreaterThanOrEqual(2);
    const ordinary = { ...view, legalActions: view.legalActions.filter(action => action.type !== 'finish') };
    // Sans budget, les niveaux à recherche gardent leurs tirages bornés : 8 graines suffisent
    // à couvrir leur repli et tiennent la durée de la CI.
    const searching = new Set(['confirme', 'expert', 'maitre']);
    for (const [name, choose] of Object.entries(policies)) {
        for (let index = 0; index < (searching.has(name) ? 8 : 64); index++) {
            const rng = seedToState(String(index));
            const result = choose(view, rng);
            expect(result[0].type, `${name}, graine ${index}`).not.toBe('finish');
            expect(result, `${name}, graine ${index}`).toEqual(choose(ordinary, rng));
        }
    }
});
