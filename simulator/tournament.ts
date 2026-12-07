import { performance } from 'node:perf_hooks';
import type { DiagnosticChoose } from '../src/ai/policy.js';
import { createRandomAi } from '../src/ai/random.js';
import { multipliers, type Contract } from '../src/engine/bidding.js';
import { calculateScore, createGame } from '../src/engine/index.js';
import { variant, type PlayerCount } from '../src/engine/variants.js';
import { emptyMoments, observe, summarizeMoments, type Moments } from './moments.js';
import { Breakdown } from './breakdown.js';
import { budgetWithOverrides, policies, type AiLevel, type Budgets } from './policies.js';
import { createReport, runDeal } from './run-deal.js';
import { summarizeDecisionTimings } from './timings.js';

export { isAiLevel, type AiLevel } from './policies.js';

const contracts = Object.keys(multipliers) as Contract[];

export function newStats(level: AiLevel) {
    return {
        name: level, level, scoreMoments: emptyMoments(), decisionTimings: [] as number[],
        contracts: { petite: { takes: 0, wins: 0 }, garde: { takes: 0, wins: 0 },
            'garde-sans': { takes: 0, wins: 0 }, 'garde-contre': { takes: 0, wins: 0 } }
    };
}

export function confidence95(deals: number, mean: number, standardDeviation: number) {
    if (deals < 2) return null;
    const margin = 1.959964 * standardDeviation / Math.sqrt(deals);
    return { lower: mean - margin, upper: mean + margin };
}

export interface Shard {
    index: number;
    count: number;
}

export function summarizeLevel(stat: ReturnType<typeof newStats>, players: PlayerCount, diagnostics?: Breakdown) {
    const deals = stat.scoreMoments.n;
    const takes = contracts.reduce((sum, contract) => sum + stat.contracts[contract].takes, 0);
    const successByContract = Object.fromEntries(contracts.map(contract => {
        const { takes, wins } = stat.contracts[contract];
        return [contract, { takes, wins, successPercent: takes ? 100 * wins / takes : null }];
    }));
    const detail = diagnostics?.summarize(deals, successByContract, players);
    return {
        name: stat.name, level: stat.level, deals, ...summarizeMoments(stat.scoreMoments),
        takeFrequency: takes / deals, successByContract, ...summarizeDecisionTimings(stat.decisionTimings),
        ...(detail && { breakdown: detail })
    };
}

export function summarizeComparison(testedLevel: AiLevel, moments: Moments,
    reference?: { referenceLevel: AiLevel; seatsPerLevel: number[] }) {
    const deals = moments.n;
    const { mean, standardDeviation } = summarizeMoments(moments, true);
    return {
        testedLevel, deals, mean, standardDeviation,
        z: standardDeviation ? mean / (standardDeviation / Math.sqrt(deals)) : null,
        ...(reference && { ...reference, confidence95: confidence95(deals, mean, standardDeviation), moments })
    };
}

export function summarizeEngine(timings: number[]) {
    timings.sort((a, b) => a - b);
    return { engineMsP50: timings[Math.ceil(timings.length / 2) - 1] ?? 0, engineMsMax: timings.at(-1) ?? 0 };
}

export function tournament(rounds: number, seed: string, levels: readonly AiLevel[], rotateSeats: boolean,
    breakdown = false, overrides: Partial<Record<AiLevel, DiagnosticChoose>> = {}, players: PlayerCount = 4, compare?: readonly [AiLevel, AiLevel],
    budgets: Budgets = {}, shard?: Shard) {
    const { seats } = variant(players);
    if (levels.length !== seats.length || !Number.isSafeInteger(rounds) || rounds < 1) {
        throw new RangeError('Tournoi invalide');
    }
    if (shard && (!compare || !Number.isSafeInteger(shard.index) || !Number.isSafeInteger(shard.count)
        || shard.index < 0 || shard.index >= shard.count || shard.count > rounds)) {
        throw new RangeError('Morceau de comparaison invalide');
    }
    const budgetFor = budgetWithOverrides(budgets);
    const tested = compare?.[0] ?? levels[0]!;
    const testedSeats = compare ? levels.filter(level => level === tested).length : 1;
    const otherSeats = players - testedSeats;
    if (compare && (testedSeats !== Math.floor(players / 2)
        || levels.filter(level => level === compare[1]).length !== otherSeats)) {
        throw new RangeError('Comparaison invalide');
    }
    const now = () => performance.now();
    const lineup = levels.map(level => overrides[level] ?? policies[level]);
    const started = performance.now();
    const report = createReport(seed, rounds, players);
    const stats = new Map(levels.map(level => [level, newStats(level)]));
    const diagnostics = breakdown ? new Map([...stats.keys()].map(level => [level, new Breakdown()])) : undefined;
    const differences = emptyMoments();
    const engineTimings: number[] = [];
    const rotations = rotateSeats || compare ? seats : [0];
    for (let index = shard?.index ?? 0; index < rounds; index += shard?.count ?? 1) {
        const roundSeed = JSON.stringify([seed, index]);
        // En comparaison, un tirage indépendant par donne et chacune des rotations
        // joue à tour de rôle avec chaque donneur, même quand les tailles des groupes diffèrent.
        const dealer = seats[(compare ? Math.floor(index / players) : index) % players]!;
        const initial = createGame({ players, dealer, seed: roundSeed });
        let difference = 0;
        for (const offset of compare ? [index % players] : rotations) {
            const entries = seats.map(player => (player + seats.length - offset) % seats.length);
            const ai = seats.map(player => createRandomAi(roundSeed, player));
            const state = runDeal(initial, report, view => {
                const player = view.player;
                const entry = entries[player]!;
                const level = levels[entry]!;
                const stat = stats.get(level)!;
                const start = now();
                const [action, next, error] = lineup[entry]!(view, ai[player], budgetFor(level, start, now));
                stat.decisionTimings.push(now() - start);
                ai[player] = next;
                diagnostics?.get(level)?.observeDecision(view, action, error);
                return action;
            }, engineTimings, true);
            const score = calculateScore(state);
            for (const player of seats) {
                const entry = entries[player]!;
                const stat = stats.get(levels[entry]!)!;
                const points = (score?.scores[player] ?? 0) / 2;
                observe(stat.scoreMoments, points);
                const isTested = compare ? stat.level === tested : entry === 0;
                difference += isTested ? points / testedSeats : -points / otherSeats;
                if (score) diagnostics?.get(stat.level)?.observeScore(player, initial.hands[player]!, state, score);
                if (score?.taker === player) {
                    const contract = stat.contracts[score.contract];
                    contract.takes++;
                    contract.wins += Number(score.won);
                }
            }
        }
        observe(differences, difference / (compare ? 1 : rotations.length));
    }
    const ai = [...stats.values()].map(stat => ({
        ...summarizeLevel(stat, players, diagnostics?.get(stat.level)),
        ...(compare && { scoreMoments: stat.scoreMoments })
    }));
    return {
        ...report, players, budgets, rotations: rotations.length, ai,
        comparison: summarizeComparison(tested, differences, compare && {
            referenceLevel: compare[1], seatsPerLevel: [testedSeats, otherSeats]
        }),
        ...summarizeEngine(engineTimings), durationMs: performance.now() - started,
        ...(shard && {
            shard,
            timings: { engine: engineTimings, decisions: [...stats.values()].map(stat => stat.decisionTimings) },
            ...(diagnostics && { breakdownCounts: [...diagnostics.values()].map(detail => detail.counts) })
        })
    };
}
