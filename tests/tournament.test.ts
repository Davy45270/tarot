import { expect, it, vi } from 'vitest';
import { variant } from '../src/engine/variants.js';
import type { DiagnosticChoose } from '../src/ai/policy.js';
import * as runner from '../simulator/run-deal.js';
import { mergeComparisons } from '../simulator/merge.js';
import { createReport, parseSimulateOptions, simulateFromArgs } from '../simulator/simulate.js';
import { confidence95, tournament, type AiLevel } from '../simulator/tournament.js';

const rounds = Number(process.env['TOURNAMENT_RUNS'] ?? '50');
const seed = 'tarot-v0.2';

function evaluate(reference: AiLevel, rounds: number) {
    const tested = 'amateur';
    const report = tournament(rounds, seed, [tested, reference, reference, reference], true);
    console.info(JSON.stringify({
        tested, reference, durationMs: report.durationMs, completed: report.completed,
        cancelled: report.cancelled, comparison: report.comparison, ai: report.ai
    }));
    expect(report.violations).toEqual(createReport(seed, rounds).violations);
    expect(report.completed + report.cancelled.tousPassent).toBe(rounds * 4);
    expect(report.rotations).toBe(4);
    expect(report.ai.map(ai => ai.deals)).toEqual([rounds * 4, rounds * 12]);
    expect(report.comparison.mean).toBeCloseTo(report.ai[0]!.mean - report.ai[1]!.mean);
    expect(report.comparison.mean).toBeGreaterThan(0);
    return report;
}

it('I06 Fait tourner l’amateur contre trois débutants et mesure son avantage', () => {
    evaluate('debutant', rounds);
}, 120_000);

it('conserve un avantage de l’amateur sur trois aléatoires en 50 donnes', () => {
    evaluate('random', 50);
}, 120_000);

it('rejoue une distribution avec le même donneur et le même PRNG pour chaque rotation', () => {
    const lineup = ['random', 'random', 'random', 'random'] as const;
    const single = tournament(3, seed, lineup, false);
    const rotated = tournament(3, seed, lineup, true);
    expect(rotated.completed).toBe(4 * single.completed);
    expect(rotated.ai[0]!.standardDeviation).toBeCloseTo(single.ai[0]!.standardDeviation);
    expect(rotated.comparison.mean).toBeCloseTo(0);
    for (const contract of ['petite', 'garde', 'garde-sans', 'garde-contre'] as const) {
        expect(rotated.contracts[contract]).toBe(4 * single.contracts[contract]);
    }
});

it('ajoute le détail par niveau seulement à la demande et réconcilie les scores', () => {
    const lineup = ['amateur', 'debutant', 'debutant', 'debutant'] as const;
    const standard = tournament(3, seed, lineup, true);
    const detailed = tournament(3, seed, lineup, true, true);
    const reportWithoutTimings = ({ durationMs: _duration, engineMsP50: _p50, engineMsMax: _max, ai, ...report }: typeof standard) => ({
        ...report,
        ai: ai.map(({ meanDecisionMs: _mean, maxDecisionMs: _max, p50DecisionMs: _decisionP50, p95DecisionMs: _decisionP95, breakdown: _breakdown, ...level }) => level)
    });
    expect(reportWithoutTimings(detailed)).toEqual(reportWithoutTimings(standard));
    for (const level of standard.ai) expect(level).not.toHaveProperty('breakdown');
    expect(Object.keys(standard.ai[0]!)).toEqual([
        'name', 'level', 'deals', 'mean', 'standardDeviation', 'takeFrequency', 'successByContract',
        'decisions', 'meanDecisionMs', 'p50DecisionMs', 'p95DecisionMs', 'maxDecisionMs'
    ]);

    for (const level of detailed.ai) {
        const detail = level.breakdown!;
        const byContract = Object.values(detail.bidding.byContract);
        const takes = byContract.reduce((sum, contract) => sum + contract.takes, 0);
        const contribution = detail.scoreContribution;
        expect(takes + detail.defense.count).toBe(level.deals - detailed.cancelled.tousPassent * (level.level === 'amateur' ? 1 : 3));
        expect(byContract.reduce((sum, contract) => sum + contract.takeFrequency, 0)).toBeCloseTo(level.takeFrequency);
        expect(detail.discard.count).toBe(detail.bidding.byContract['petite']!.takes + detail.bidding.byContract['garde']!.takes);
        expect(contribution.takingPerDeal + contribution.defendingPerDeal).toBeCloseTo(level.mean);
        expect((detail.bidding.meanScore ?? 0) * takes).toBeCloseTo(contribution.takingTotal);
        expect((detail.defense.meanScore ?? 0) * detail.defense.count).toBeCloseTo(contribution.defendingTotal);
    }
    expect(detailed.ai[0]!.breakdown!.errors.total).toBe(0);
    expect(detailed.ai[1]!.breakdown!.errors.playErrors).toBeGreaterThan(0);
});

it.each([3, 5] as const)('I06 Fait tourner l’amateur contre les débutants à %i joueurs sans violation et avec un avantage', players => {
    const lineup = Array.from({ length: players }, (_, seat): AiLevel => seat === 0 ? 'amateur' : 'debutant');
    const variantSeed = `tarot-validation-${players}`;
    const report = tournament(rounds, variantSeed, lineup, true, players === 5, undefined, players);
    expect(report.violations).toEqual(createReport(variantSeed, rounds, players).violations);
    expect(report.completed + report.cancelled.tousPassent).toBe(rounds * players);
    expect(report.rotations).toBe(players);
    expect(report.ai.map(ai => ai.deals)).toEqual([rounds * players, rounds * players * (players - 1)]);
    expect(report.comparison.mean).toBeCloseTo(report.ai[0]!.mean - report.ai[1]!.mean);
    expect(report.comparison.mean).toBeGreaterThan(0);
    if (players === 5) {
        expect(report.attack!.solo + report.attack!.partnered).toBe(report.completed);
        expect(report.ai.reduce((sum, level) => sum + level.breakdown!.partner!.count, 0)).toBe(report.attack!.partnered);
        for (const level of report.ai) {
            const contribution = level.breakdown!.scoreContribution;
            expect(contribution.takingPerDeal + contribution.defendingPerDeal + contribution.partnerPerDeal!)
                .toBeCloseTo(level.mean);
        }
    }
}, 180_000);

it.each([false, true])('I06 Transmet la rotation et les cinq niveaux du CLI au tournoi (option explicite : %s)', explicit => {
    const levels = ['amateur', 'debutant', 'debutant', 'debutant', 'debutant'];
    const runTournament = vi.fn(tournament);
    const { report, output } = simulateFromArgs([
        '--players', '5', '--rounds', '2', '--seed', seed, '--ai', levels.join(','),
        '--rotate-seats', '--output', 'r.json', ...(explicit ? ['--tournament'] : [])
    ], runTournament);
    expect(runTournament).toHaveBeenCalledExactlyOnceWith(2, seed, levels, true, undefined, undefined, 5, undefined, {});
    expect(report).toMatchObject({ rotations: 5, rounds: 2 });
    expect(output).toBe('r.json');
});

it('I07 Rapporte les temps moyens et maximaux de décision des deux niveaux', () => {
    const report = tournament(3, seed, ['amateur', 'debutant', 'debutant'], true, false, undefined, 3);
    expect(report.ai.map(ai => ai.level)).toEqual(['amateur', 'debutant']);
    for (const ai of report.ai) {
        expect(ai.decisions).toBeGreaterThan(0);
        expect(ai.meanDecisionMs).toBeGreaterThanOrEqual(0);
        expect(ai.maxDecisionMs).toBeGreaterThanOrEqual(ai.meanDecisionMs);
        expect(ai.p50DecisionMs).toBeGreaterThan(0);
        expect(ai.p95DecisionMs).toBeGreaterThanOrEqual(ai.p50DecisionMs);
        expect(ai.maxDecisionMs).toBeGreaterThanOrEqual(ai.p95DecisionMs);
    }
});

it('Accepte un niveau confirmé seul et rapporte ses temps par décision', () => {
    const { report } = simulateFromArgs(['--ai', 'confirme', '--rounds', '3', '--seed', seed, '--budget', 'confirme=5']);
    expect(report.completed).toBe(3);
    expect(report.budgets).toEqual({ confirme: 5 });
    expect(report.ai).toHaveLength(1);
    expect(report.ai[0]!.level).toBe('confirme');
    expect(report.ai[0]!.p50DecisionMs).toBeGreaterThan(0);
    expect(report.ai[0]!.p95DecisionMs).toBeGreaterThanOrEqual(report.ai[0]!.p50DecisionMs);
    expect(report.ai[0]!.maxDecisionMs).toBeGreaterThanOrEqual(report.ai[0]!.p95DecisionMs);
});

it.each([[3, [1, 2]], [4, [2, 2]], [5, [2, 3]]] as const)(
    'Compare deux niveaux à %i joueurs, avec des sièges tournants et un effectif fixe', (players, seatsPerLevel) => {
        const runTournament = vi.fn(tournament);
        simulateFromArgs(['--compare', 'confirme,amateur', '--rounds', '12', '--seed', seed,
            '--players', String(players), '--budget', 'confirme=0'], runTournament);
        const report = runTournament.mock.results[0]!.value as ReturnType<typeof tournament>;
        expect(report).toMatchObject({ rotations: players, rounds: 12, comparison: {
            testedLevel: 'confirme', referenceLevel: 'amateur', seatsPerLevel, deals: 12
        } });
        expect(report.violations).toEqual(createReport(seed, 12, players).violations);
        expect(report.ai).toMatchObject(seatsPerLevel.map((seats, index) => ({
            level: ['confirme', 'amateur'][index], deals: 12 * seats
        })));
        expect(report.comparison.confidence95?.upper).toBeGreaterThan(report.comparison.confidence95!.lower);
        expect(report.comparison.mean).toBeCloseTo(report.ai[0]!.mean - report.ai[1]!.mean);
    });

it('Utilise l’erreur type des différences par donne dans l’intervalle à 95 %', () => {
    expect(confidence95(1, 2, 0)).toBeNull();
    const interval = confidence95(100, 2, 5)!;
    expect(interval.lower).toBeCloseTo(1.02);
    expect(interval.upper).toBeCloseTo(2.98);
});

it('Accepte la comparaison entre Maître et Expert', () => {
    expect(parseSimulateOptions(['--compare', 'maitre,expert']).compare).toEqual(['maitre', 'expert']);
});

it.each(['confirme', 'confirme,confirme', 'inconnu,expert', 'confirme,amateur,random'])(
    'Rejette une paire de comparaison invalide : %s', value => {
        expect(() => simulateFromArgs(['--compare', value])).toThrow(/deux niveaux distincts/);
    });

it('T02 Conserve l’effectif après 2 000 observations même si l’intervalle exclut déjà zéro', () => {
    let observed = 0;
    const runDeal = vi.spyOn(runner, 'runDeal').mockImplementation(initial => {
        const testedSeat = variant(4).seats[observed++ % 4]!;
        const scores = [-20, -20, -20, -20];
        scores[testedSeat] = 60;
        return { ...initial, lastScore: {
            taker: testedSeat, partner: null, contract: 'garde', won: true, scores,
            bouts: 2, takerHalfPoints: 92, defenseHalfPoints: 90, target: 82, margin: 10,
            base: 120, petitAuBout: 0, handful: 0, slam: 0, total: 120
        } };
    });
    try {
        const report = tournament(2001, seed, ['amateur', 'amateur', 'debutant', 'debutant'], true,
            false, undefined, 4, ['amateur', 'debutant']);
        expect(report.comparison.confidence95?.lower).toBeGreaterThan(0);
        expect(report.comparison.deals).toBe(2001);
        expect(runDeal).toHaveBeenCalledTimes(2001);
    } finally {
        runDeal.mockRestore();
    }
});

it('T02 Fusionne deux morceaux de 40 donnes avec les mêmes graines et rotations que la campagne entière', () => {
    const args = ['--compare', 'amateur,debutant', '--rounds', '40', '--players', '5',
        '--seed', seed, '--breakdown', '--budget', 'confirme=15,expert=50,maitre=150'];
    const whole = simulateFromArgs(args, tournament).report as ReturnType<typeof tournament>;
    const shards = ['0/2', '1/2'].map(shard =>
        simulateFromArgs([...args, '--shard', shard]).report as ReturnType<typeof tournament>);
    expect(shards.map(report => report.comparison.moments?.n)).toEqual([20, 20]);
    const merged = mergeComparisons([...shards].reverse());
    expect(merged.budgets).toEqual({ confirme: 15, expert: 50, maitre: 150 });
    const withoutTimings = ({ durationMs: _duration, engineMsP50: _p50, engineMsMax: _max,
        ai, comparison, ...report }: ReturnType<typeof tournament>) => ({
        ...report,
        comparison: { ...comparison, mean: undefined, standardDeviation: undefined,
            z: undefined, confidence95: undefined, moments: undefined },
        ai: ai.map(({ meanDecisionMs: _mean, p50DecisionMs: _decisionP50,
            p95DecisionMs: _decisionP95, maxDecisionMs: _decisionMax, breakdown: _breakdown, ...level }) => level)
    });
    expect(withoutTimings(merged)).toEqual(withoutTimings(whole));
    expect(merged.comparison.mean).toBeCloseTo(whole.comparison.mean, 10);
    expect(merged.comparison.standardDeviation).toBeCloseTo(whole.comparison.standardDeviation, 10);
    expect(merged.comparison.confidence95?.lower).toBeCloseTo(whole.comparison.confidence95!.lower, 10);
    expect(merged.comparison.confidence95?.upper).toBeCloseTo(whole.comparison.confidence95!.upper, 10);
    expect(merged.comparison.moments?.sum).toBeCloseTo(whole.comparison.moments!.sum, 9);
    expect(merged.comparison.moments?.sumSquares).toBeCloseTo(whole.comparison.moments!.sumSquares, 8);
    for (const [index, level] of merged.ai.entries()) {
        expect(level.breakdown?.bidding.meanTakenHandValue).toBeCloseTo(whole.ai[index]!.breakdown!.bidding.meanTakenHandValue!);
        const durations = shards.flatMap(report => report.timings!.decisions[index]!).sort((a, b) => a - b);
        expect(level.p50DecisionMs).toBe(durations[Math.ceil(durations.length * 0.5) - 1]);
        expect(level.p95DecisionMs).toBe(durations[Math.ceil(durations.length * 0.95) - 1]);
        expect(level.maxDecisionMs).toBe(durations.at(-1));
    }
    expect(() => mergeComparisons([shards[0]!, shards[0]!])).toThrow(/dupliqués/);
    expect(() => mergeComparisons(shards.slice(1))).toThrow(/tous les morceaux/);
});

it.each(['0/0', '2/2', '0/51', '-1/2', '1.5/2'])('T02 Rejette le morceau invalide %s', shard => {
    expect(() => simulateFromArgs(['--compare', 'amateur,debutant', `--shard=${shard}`])).toThrow(/Morceau invalide/);
});

it.each(['confirme=-1', 'confirme=Infinity', 'confirme=', 'autre=15', 'expert=50,expert=30'])(
    'T02 Rejette le budget invalide %s', budget => {
        expect(() => simulateFromArgs(['--ai', 'expert', '--budget', budget])).toThrow(/Budget invalide/);
    });

it('T02 Injecte le budget imposé dans la décision du niveau concerné', () => {
    const observed = vi.fn<DiagnosticChoose>((view, memory) =>
        [{ type: 'bid', player: view.player, bid: 'pass' }, memory!, false]);
    const report = tournament(1, seed, ['confirme', 'amateur', 'amateur'], true, false,
        { confirme: observed, amateur: observed }, 3, ['confirme', 'amateur'], { confirme: 0 });
    expect(report.budgets).toEqual({ confirme: 0 });
    expect(observed.mock.calls).toHaveLength(3);
    for (const [view, , budget] of observed.mock.calls) {
        expect(budget).toBeDefined();
        const remaining = budget!.deadline - budget!.now();
        if (view.player === 0) expect(remaining).toBeLessThanOrEqual(0);
        else expect(remaining).toBeGreaterThan(0);
    }
});

it('Fait occuper chaque siège à chacun des niveaux dans une comparaison à quatre', () => {
    const seats: number[][] = [[], [], [], []];
    let bids = 0;
    const pass: Partial<Record<AiLevel, DiagnosticChoose>> = {
        confirme: (view, memory) => {
            seats[Math.floor(bids++ / 4)]!.push(view.player);
            return [{ type: 'bid', player: view.player, bid: 'pass' }, memory!, false];
        },
        amateur: (view, memory) => {
            bids++;
            return [{ type: 'bid', player: view.player, bid: 'pass' }, memory!, false];
        }
    };
    const levels = ['confirme', 'confirme', 'amateur', 'amateur'] as const;
    const report = tournament(4, seed, levels, true, false, pass, 4, ['confirme', 'amateur']);
    expect(seats.map(group => group.sort((a, b) => a - b))).toEqual([[0, 1], [1, 2], [2, 3], [0, 3]]);
    expect(report.cancelled.tousPassent).toBe(4);
    expect(report.comparison.confidence95).toEqual({ lower: 0, upper: 0 });
});
