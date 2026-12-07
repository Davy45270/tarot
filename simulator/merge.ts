import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { Breakdown } from './breakdown.js';
import { emptyMoments } from './moments.js';
import { createReport } from './run-deal.js';
import { newStats, summarizeComparison, summarizeEngine, summarizeLevel, type tournament } from './tournament.js';

type TournamentReport = ReturnType<typeof tournament>;

function add<Key extends string>(target: Record<Key, number>, source: Record<Key, number>) {
    for (const key of Object.keys(target) as Key[]) target[key] += source[key];
}

export function mergeComparisons(reports: readonly TournamentReport[]) {
    const first = reports[0];
    const referenceLevel = first?.comparison.referenceLevel;
    const seatsPerLevel = first?.comparison.seatsPerLevel;
    if (!first?.shard || !referenceLevel || !seatsPerLevel || first.shard.count !== reports.length) {
        throw new Error('Fournir tous les morceaux d’une même comparaison');
    }

    const { seed, rounds, players, rotations, budgets } = first;
    const tested = first.comparison.testedLevel;
    const merged = createReport(seed, rounds, players);
    const differences = emptyMoments();
    const engineTimings: number[] = [];
    const levels = [tested, referenceLevel];
    const stats = levels.map(newStats);
    const details = first.breakdownCounts ? levels.map(() => new Breakdown()) : undefined;
    const seen = new Set<number>();
    for (const report of reports) {
        const { comparison, timings, shard } = report;
        if (report.seed !== seed || report.rounds !== rounds || report.players !== players || report.rotations !== rotations
            || !isDeepStrictEqual(report.budgets, budgets) || comparison.testedLevel !== tested
            || comparison.referenceLevel !== referenceLevel || !isDeepStrictEqual(comparison.seatsPerLevel, seatsPerLevel)
            || report.ai.length !== levels.length || Boolean(report.breakdownCounts) !== Boolean(details)
            || !timings || !shard || shard.count !== reports.length || !Number.isInteger(shard.index)
            || shard.index < 0 || shard.index >= shard.count || seen.has(shard.index)) {
            throw new Error('Morceaux incompatibles ou dupliqués');
        }
        seen.add(shard.index);
        const expected = Math.ceil((rounds - shard.index) / shard.count);
        if (!comparison.moments || comparison.deals !== expected || comparison.moments.n !== expected) {
            throw new Error('Effectif de morceau incohérent');
        }
        add(differences, comparison.moments);
        merged.completed += report.completed;
        merged.durationMs += report.durationMs;
        add(merged.cancelled, report.cancelled);
        add(merged.contracts, report.contracts);
        add(merged.violations, report.violations);
        if (merged.attack && report.attack) add(merged.attack, report.attack);
        for (const duration of timings.engine) engineTimings.push(duration);
        for (const [index, stat] of stats.entries()) {
            const level = report.ai[index]!;
            const decisionTimings = timings.decisions[index];
            if (level.level !== stat.level || level.scoreMoments?.n !== expected * seatsPerLevel[index]!
                || level.decisions !== decisionTimings?.length) {
                throw new Error('Statistiques de niveau incohérentes');
            }
            add(stat.scoreMoments, level.scoreMoments);
            for (const contract of Object.keys(stat.contracts) as (keyof typeof stat.contracts)[]) {
                const { takes, wins } = level.successByContract[contract]!;
                add(stat.contracts[contract], { takes, wins });
            }
            for (const duration of decisionTimings) stat.decisionTimings.push(duration);
            if (details) details[index]!.merge(report.breakdownCounts![index]!);
        }
    }

    return {
        ...merged, players, budgets, rotations,
        ai: stats.map((stat, index) => ({
            ...summarizeLevel(stat, players, details?.[index]), scoreMoments: stat.scoreMoments
        })),
        comparison: summarizeComparison(tested, differences, { referenceLevel, seatsPerLevel }),
        ...summarizeEngine(engineTimings)
    };
}

function main(args: string[]) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { output: { type: 'string' } } });
    const reports = positionals.map(path => JSON.parse(readFileSync(path, 'utf8')) as TournamentReport);
    const report = mergeComparisons(reports);
    const json = JSON.stringify(report, null, 2) + '\n';
    if (values.output) writeFileSync(values.output, json);
    else process.stdout.write(json);
    if (Object.values(report.violations).some(count => count > 0)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
