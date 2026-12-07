import * as discards from '../../src/engine/discard.js';
import { expect, it, vi } from 'vitest';
import { seedToState } from '../../src/engine/rng.js';
import { act, example, humanView, pending, start, step } from '../../src/ui/game/controller.js';

it('tire des mémoires indépendantes de la graine de distribution en l’absence de sel imposé', () => {
    const seed = 'table-0';
    const first = start(seed, 4);
    const second = start(seed, 4);
    const oldMemories = [0, 1, 2, 3].map(seat => seedToState(JSON.stringify([seed, seat])));
    expect(first.state).toEqual(second.state);
    expect(first.aiSalt).not.toBe(second.aiSalt);
    for (const [seat, memory] of first.memories.entries()) {
        expect(memory).not.toEqual(second.memories[seat]);
        expect(oldMemories).not.toContainEqual(memory);
        expect(oldMemories).not.toContainEqual(second.memories[seat]);
    }
});

it('reproduit les mémoires avec un sel explicite indépendant de la distribution', () => {
    const first = start('table-0', 4, 4, 'amateur', 'choix IA');
    expect(start('seconde table', 4, 4, 'amateur', 'choix IA').memories).toEqual(first.memories);
    const other = start('table-0', 4, 4, 'amateur', 'autre choix IA');
    expect(other.state).toEqual(first.state);
    expect(other.memories).not.toEqual(first.memories);
});

it('joue une donne complète avec une projection filtrée pour le siège humain', () => {
    let session = start('tarot-vitrine', 1);
    for (let index = 0; index < 500 && humanView(session).phase !== 'completed'; index++) {
        const view = humanView(session);
        expect(view.player).toBe(0);
        for (const event of view.journal) {
            if (event.type === 'CardsDealt') expect(Object.keys(event)).toEqual(['type', 'hand']);
        }
        expect(view.legalActions.every(action => action.player === 0)).toBe(true);
        session = step(session, true);
    }
    const view = humanView(session);
    expect(view.phase).toBe('completed');
    expect(view.journal.filter(event => event.type === 'RoundScored')).toHaveLength(1);
    expect(view.scores.reduce((sum, score) => sum + score, 0)).toBe(0);
});

it('laisse la session intacte après un rejet ou une action au nom d’un adversaire', () => {
    const session = example('encheres')!;
    const original = structuredClone(session);
    expect(act(session, { type: 'play', player: 0, card: 'atout:21' })).toBe(session);
    expect(act(session, { type: 'bid', player: 1, bid: 'pass' })).toBe(session);
    expect(session).toEqual(original);
});

it('place les exemples aux étapes annoncées', () => {
    const first = humanView(example('premier-pli')!);
    expect(first.phase).toBe('playing');
    expect(first.turn).toBe(0);
    expect(first.currentTrick.length).toBeGreaterThan(0);
    expect(first.journal.some(event => event.type === 'TrickCompleted')).toBe(false);
    const middle = humanView(example('milieu')!);
    expect(middle.turn).toBe(0);
    expect(middle.journal.filter(event => event.type === 'TrickCompleted')).toHaveLength(8);
    const complete = example('pli-complet')!;
    const completedTrick = pending(humanView(complete), complete.acknowledged)?.event;
    expect(completedTrick?.type).toBe('TrickCompleted');
    expect(completedTrick?.type === 'TrickCompleted' && completedTrick.plays.map(play => play.player).sort())
        .toEqual([0, 1, 2, 3]);
    expect(humanView(example('score')!).phase).toBe('completed');
});

it('présente les cinq enchères légales au siège humain dans l’exemple enchères', () => {
    const view = humanView(example('encheres')!);
    expect(view.phase).toBe('bidding');
    expect(view.turn).toBe(0);
    expect(view.contract).toBeNull();
    expect(view.legalActions).toEqual(['pass', 'petite', 'garde', 'garde-sans', 'garde-contre']
        .map(bid => ({ type: 'bid', player: 0, bid })));
});

it('Un tournoi libre enchaîne les donnes jusqu’à son arrêt rejouable', () => {
    let session = start('tarot-vitrine', 'libre', 5);
    for (let index = 0; index < 500 && session.state.completed === 0; index++) session = step(session, true);
    expect(session.state.completed).toBe(1);
    expect(session.state.phase).toBe('bidding');
    const before = session.state.scores;
    const finished = act(session, { type: 'finish', player: 0 });
    expect(finished.state.phase).toBe('completed');
    expect(finished.state.scores).toEqual(before);
    expect(act(finished, { type: 'finish', player: 0 })).toBe(finished);
    const fixed = start('tarot-vitrine', 5, 5);
    expect(act(fixed, { type: 'finish', player: 0 })).toBe(fixed);
});

it.each([3, 5] as const)('Un jeu d’exemples déterministes couvre les cinq étapes à %i joueurs', players => {
    const kinds = ['encheres', 'premier-pli', 'milieu', 'pli-complet', 'score'];
    const sessions = kinds.map(kind => {
        const session = example(kind, players, 'tarot-vitrine')!;
        expect(session.state.players).toBe(players);
        expect(example(kind, players, 'tarot-vitrine')).toEqual(session);
        return session;
    });
    const [bidding, first, middle, complete, score] = sessions.map(humanView);
    expect(bidding!.phase).toBe('bidding');
    expect(first!.currentTrick).toHaveLength(players - 1);
    expect(first!.journal.filter(event => event.type === 'TrickCompleted')).toHaveLength(0);
    expect(middle!.journal.filter(event => event.type === 'TrickCompleted')).toHaveLength(8);
    expect(pending(complete!, sessions[3]!.acknowledged)?.event).toMatchObject({ type: 'TrickCompleted' });
    expect(score!.phase).toBe('completed');
});

it('Joue l’écart de mesure-17 sans énumérer ses 74 613 combinaisons', () => {
    let session = step(step(start('mesure-17', 1, 3)));
    session = act(session, { type: 'bid', player: 0, bid: 'pass' });
    expect(session.state).toMatchObject({ phase: 'discard', turn: 1 });
    const exhaustive = vi.spyOn(discards, 'legalDiscards');
    try {
        const next = step(session);
        expect(next.state.phase).toBe('slam');
        expect(next.actions.at(-1)).toEqual({ type: 'discard', player: 1,
            cards: ['pique:13', 'trefle:13', 'trefle:3', 'carreau:12', 'trefle:6', 'trefle:11'] });
        expect(exhaustive).not.toHaveBeenCalled();
    } finally {
        exhaustive.mockRestore();
    }
});
