import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { availableAiLevels } from '../src/ai/levels.js';
import { applyAction, createGame, getPlayerView, replay, type Action } from '../src/engine/index.js';
import { seedToState } from '../src/engine/rng.js';

it('T04 Interdit le hasard implicite dans les sources de l’IA', () => {
    const directory = new URL('../src/ai/', import.meta.url);
    for (const file of readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'))) {
        expect(readFileSync(new URL(file, directory), 'utf8'), file).not.toMatch(/\bMath\s*(?:\.\s*random|\[\s*['"]random['"]\s*\])/);
    }
});

it.each(availableAiLevels)('T04 Reproduit les décisions et le journal avec $label', level => {
    const initial = createGame({ players: 5, seed: 'rejeu de décision' });
    const choose = level.create();
    let state = initial;
    let memory = seedToState('rejeu de décision');
    const actions: Action[] = [];
    let searched = false;
    const budget = () => {
        let ticks = 0;
        return { deadline: 1500, now: () => ticks++ };
    };
    while (state.turn !== null) {
        expect(actions.length).toBeLessThan(250);
        const view = getPlayerView(state, state.turn);
        const decision = choose(view, memory, budget());
        expect(choose(structuredClone(view), structuredClone(memory), budget())).toEqual(decision);
        const [action, next] = decision;
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(result.error);
        state = result.state;
        searched ||= next !== memory;
        memory = next;
        actions.push(action);
    }
    if (level.id === 'expert' || level.id === 'maitre') expect(searched).toBe(true);
    expect(state.completed).toBe(1);
    expect(replay(initial, actions).journal).toEqual(state.journal);
});
