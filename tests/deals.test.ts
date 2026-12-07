import { expect, it } from 'vitest';
import { parseSimulateOptions, simulate } from '../simulator/simulate.js';
import { availableAiLevels } from '../src/ai/levels.js';
import { decisionBudget } from '../simulator/policies.js';
import { createReport, runDeal } from '../simulator/run-deal.js';
import { applyAction, createGame } from '../src/engine/index.js';

const levels = ['random', ...availableAiLevels.map(level => level.id)] as const;
const checkCases = ([3, 4, 5] as const).flatMap(players => levels.map(level => ({ players, level })));

it.each(checkCases)('T16 Vérifie les invariants à $players joueurs avec $level', ({ players, level }) => {
    const rounds = Number(process.env['DEALS_RUNS'] ?? '50');
    const report = simulate(rounds, 'tarot-v0.1', players, level, (level, started, now) => {
        if (level !== 'confirme' && level !== 'expert' && level !== 'maitre') return decisionBudget(level, started, now);
        // Les niveaux à recherche : 5 ms sur une horloge injectée couvrent l'interruption et le repli tout
        // en bornant le coût des 1 000 donnes en CI. Les recherches terminées
        // et les échéances réelles sont couvertes dans les tests des politiques.
        let ticks = 0;
        return { deadline: 5, now: () => ticks++ / 10 };
    });
    console.info(JSON.stringify({ players, level, ...report }));
    if (players === 5) {
        expect(report.attack).toBeDefined();
        expect(report.attack!.solo + report.attack!.partnered).toBe(rounds);
    }
    expect(report.completed).toBe(rounds);
    expect(report.violations).toEqual({
        cardsLost: 0, duplicates: 0, illegalAccepted: 0, blocked: 0,
        pointsNot91: 0, scoreSumNonZero: 0, replayMismatch: 0
    });
    expect(Object.values(report.contracts).reduce((sum, count) => sum + count, 0)).toBe(rounds);
}, 120_000);

it('T01 Le simulateur lit les niveaux Expert et Maître dans le registre commun', () => {
    expect(parseSimulateOptions(['--ai', 'expert']).levels).toEqual(['expert']);
    expect(parseSimulateOptions(['--ai', 'maitre']).levels).toEqual(['maitre']);
    expect(parseSimulateOptions(['--compare', 'expert,confirme']).compare).toEqual(['expert', 'confirme']);
});

it.each([3, 5] as const)('R6 Accepte --players %i dans les options de simulation', players => {
    expect(parseSimulateOptions(['--players', String(players), '--rounds', '7', '--seed', 'options']))
        .toMatchObject({ players, rounds: 7, values: { seed: 'options', ai: 'random' } });
});

it('compte chaque action illégale acceptée par un moteur de test permissif', () => {
    const initial = createGame({ players: 3, seed: 'sonde illégale acceptée' });
    const report = createReport(initial.seed, 1, initial.players);
    const apply: typeof applyAction = (state, action) => {
        const result = applyAction(state, action);
        if (result.ok) return result;
        return applyAction(state, { type: 'bid', player: state.turn!, bid: 'pass' });
    };
    runDeal(initial, report, view => view.legalActions[0], [], true, apply);
    expect(report.cancelled.tousPassent).toBe(1);
    expect(report.violations.illegalAccepted).toBe(initial.players);
    expect(report.violations.blocked).toBe(0);
});

it('Rapporte des temps moteur strictement positifs sur une donne', () => {
    const report = simulate(1, 'mesure moteur');
    expect(report.completed).toBe(1);
    expect(report.engineMsP50).toBeGreaterThan(0);
    expect(report.engineMsMax).toBeGreaterThan(0);
    expect(report.ai[0]!.level).toBe('random');
    expect(report.ai[0]!.p50DecisionMs).toBeGreaterThan(0);
    expect(report.ai[0]!.p95DecisionMs).toBeGreaterThanOrEqual(report.ai[0]!.p50DecisionMs);
});
