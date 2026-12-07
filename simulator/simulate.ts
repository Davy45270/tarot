import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chooseRandomAction, createRandomAi } from '../src/ai/random.js';
import { createGame, type PlayerId } from '../src/engine/index.js';
import { isPlayerCount, nextSeat, variant, type PlayerCount } from '../src/engine/variants.js';
import { createReport, runDeal } from './run-deal.js';
import { budgetWithOverrides, decisionBudget, isAiLevel, policies, type AiLevel, type Budgets } from './policies.js';
import { summarizeDecisionTimings } from './timings.js';
import { tournament } from './tournament.js';

export { createReport, illegalProbe } from './run-deal.js';

export function simulate(rounds: number, seed: string, players: PlayerCount = 4, level: AiLevel = 'random', budgetFor = decisionBudget) {
    const report = createReport(seed, rounds, players);
    const { seats } = variant(players);
    const started = performance.now();
    const timings: number[] = [];
    const decisionTimings: number[] = [];
    const now = () => performance.now();
    const decide = policies[level];
    let dealer: PlayerId = 0;
    for (let index = 0; index < rounds; index++) {
        const roundSeed = JSON.stringify([seed, index]);
        const initial = createGame({ players, dealer, seed: roundSeed });
        const ai = seats.map(player => createRandomAi(roundSeed, player));
        const state = runDeal(initial, report, view => {
            const tick = now();
            const [action, next] = level === 'random' ? chooseRandomAction(view, ai[view.player]!)
                : decide(view, ai[view.player], budgetFor(level, tick, now));
            decisionTimings.push(now() - tick);
            ai[view.player] = next;
            return action;
        }, timings);
        dealer = nextSeat(state.dealer, players);
    }
    timings.sort((a, b) => a - b);
    report.durationMs = performance.now() - started;
    report.engineMsP50 = timings[Math.ceil(timings.length / 2) - 1] ?? 0;
    report.engineMsMax = timings.at(-1) ?? 0;
    return { ...report, ai: [{ name: level, level, ...summarizeDecisionTimings(decisionTimings) }] };
}

function parseBudgets(value?: string): Budgets {
    const budgets: Budgets = {};
    for (const item of value?.split(',') ?? []) {
        const match = /^([a-z0-9-]+)=(\d+(?:\.\d+)?)$/.exec(item);
        const level = match?.[1];
        const ms = Number(match?.[2]);
        if (!level || !isAiLevel(level) || Object.hasOwn(budgets, level) || !Number.isFinite(ms)) {
            throw new Error('Budget invalide : indiquer --budget niveau=ms[,niveau=ms]');
        }
        budgets[level] = ms;
    }
    return budgets;
}

export function parseSimulateOptions(args: string[]) {
    const { values } = parseArgs({
        args,
        options: {
            players: { type: 'string', default: '4' },
            rounds: { type: 'string', default: '50' },
            seed: { type: 'string', default: 'tarot' },
            output: { type: 'string' },
            ai: { type: 'string', default: 'random' },
            tournament: { type: 'boolean' },
            compare: { type: 'string' },
            budget: { type: 'string' },
            shard: { type: 'string' },
            breakdown: { type: 'boolean' },
            'rotate-seats': { type: 'boolean' }
        }
    });
    const rounds = Number(values.rounds);
    const players = Number(values.players);
    if (!isPlayerCount(players) || String(players) !== values.players || !Number.isSafeInteger(rounds) || rounds < 1) {
        throw new Error('Options attendues : --players 3|4|5 --rounds <entier positif>');
    }
    const compare = values.compare?.split(',');
    const budgets = parseBudgets(values.budget);
    const match = values.shard === undefined ? undefined : /^(\d+)\/(\d+)$/.exec(values.shard);
    const shard = match ? { index: Number(match[1]), count: Number(match[2]) } : undefined;
    if (values.shard !== undefined && (!compare || !shard || shard.index >= shard.count || shard.count > rounds)) {
        throw new Error('Morceau invalide : indiquer --compare et --shard i/n avec 0 ≤ i < n ≤ rounds');
    }
    const levels = values.ai.split(',');
    const isTournament = values.tournament === true || levels.length > 1;
    if (compare) {
        const [first, second] = compare;
        if (compare.length !== 2 || !first || !second || !isAiLevel(first) || !isAiLevel(second) || first === second
            || isTournament || args.some(arg => arg === '--ai' || arg.startsWith('--ai='))) {
            throw new Error(`Indiquer deux niveaux distincts pour --compare (${Object.keys(policies).join(', ')})`);
        }
        const lineup = variant(players).seats.map(seat => seat < Math.floor(players / 2) ? first : second);
        return { values, rounds, players, budgets, shard, levels: lineup, isTournament: true, compare: [first, second] as const };
    }
    if (!levels.every(isAiLevel) || (isTournament && levels.length !== players)) {
        throw new Error(`Indiquer un niveau ou ${players} niveaux pour --ai (${Object.keys(policies).join(', ')})`);
    }
    if (!isTournament && (values['rotate-seats'] || values.breakdown)) {
        throw new Error('Indiquer un niveau par siège pour un tournoi.');
    }
    return { values, rounds, players, budgets, levels, isTournament };
}

export function simulateFromArgs(args: string[], runTournament = tournament) {
    const { values, rounds, players, levels, isTournament, compare, budgets, shard } = parseSimulateOptions(args);
    const report = compare
        ? runTournament(rounds, values.seed, levels, true, values.breakdown, undefined, players, compare, budgets, shard)
        : isTournament ? runTournament(rounds, values.seed, levels, values['rotate-seats'] ?? false, values.breakdown, undefined, players, undefined, budgets)
        : { ...simulate(rounds, values.seed, players, levels[0], budgetWithOverrides(budgets)), budgets };
    return { report, output: values.output };
}

function main(args: string[]): void {
    const { report, output } = simulateFromArgs(args);
    const json = JSON.stringify(report, null, 2) + '\n';
    if (output) writeFileSync(output, json);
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
