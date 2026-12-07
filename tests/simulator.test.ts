import { expect, it, vi } from 'vitest';
import { chooseConfirmedHeuristic } from '../src/ai/confirmed.js';
import { applyAction, createGame, getPlayerView } from '../src/engine/index.js';
import { seedToState } from '../src/engine/rng.js';
import * as runner from '../simulator/run-deal.js';
import { tournament } from '../simulator/tournament.js';

it('signale un écart de rejeu à nombre de donnes identique', () => {
    const seed = 'contrôle du rejeu';
    const initial = createGame({ players: 4, seed });
    const decide: Parameters<typeof runner.runDeal<4>>[2] = view => view.phase === 'bidding'
        ? { type: 'bid', player: view.player, bid: view.contract === null ? 'garde-sans' : 'pass' }
        : chooseConfirmedHeuristic(view)[0];
    const reference = runner.createReport(seed, 1);
    const replayable = runner.runDeal(initial, reference, decide, []);
    expect(reference).toMatchObject({ completed: 1, violations: { replayMismatch: 0 } });

    const report = runner.createReport(seed, 1);
    const altered = runner.runDeal(initial, report, decide, [], false, (state, action) => {
        const result = applyAction(state, action);
        if (!result.ok || result.state.phase !== 'completed') return result;
        const [first, second, ...rest] = result.state.scores;
        return { ...result, state: { ...result.state, scores: [first! + 2, second! - 2, ...rest] } };
    });
    expect(altered.completed).toBe(replayable.completed);
    expect(altered.scores).not.toEqual(replayable.scores);
    expect(report.violations.replayMismatch).toBe(1);
});

it('sonde aussi une enchère insuffisante du joueur qui a la main', () => {
    const initial = createGame({ players: 4, seed: 'enchères de simulation' });
    const bid = applyAction(initial, { type: 'bid', player: initial.turn!, bid: 'petite' });
    if (!bid.ok) throw new Error(bid.error);
    const view = getPlayerView(bid.state, bid.state.turn!);

    const [probe] = runner.illegalProbe(view, seedToState('contre-exemple'));
    expect(probe).toEqual({ type: 'bid', player: view.player, bid: 'petite' });
    expect(applyAction(bid.state, probe).ok).toBe(false);
});

it('rapporte le maximum des temps moteur distinct de la médiane', () => {
    const run = vi.spyOn(runner, 'runDeal').mockImplementation((initial, _report, _decide, timings) => {
        timings.push(13, 2, 5);
        return initial;
    });
    try {
        const report = tournament(1, 'mesures moteur', ['random', 'random', 'random', 'random'], false);
        expect(report).toMatchObject({ engineMsP50: 5, engineMsMax: 13 });
    } finally {
        run.mockRestore();
    }
});
