import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { beginnerBidNoise, beginnerErrorPercent, bidThresholds, policy, type BidThresholds } from '../src/ai/policy.js';
import { isPlayerCount, variant } from '../src/engine/variants.js';
import { tournament, type AiLevel } from './tournament.js';

const { values } = parseArgs({ options: { players: { type: 'string', default: '4' } } });
const requestedPlayers = Number(values.players);
if (!isPlayerCount(requestedPlayers) || String(requestedPlayers) !== values.players) throw new Error('Choisir --players 3|4|5');
const players = requestedPlayers;

const seed = `tarot-calibrage-${players}`;
const validationSeed = `tarot-validation-${players}`;
const rounds = 200;
const started = performance.now();
const lineup = variant(players).seats.map((seat): AiLevel => seat === 0 ? 'amateur' : 'debutant');
const grid: Record<typeof players, readonly BidThresholds[]> = {
    3: [32, 35, 38, 41].flatMap(petite => [
        [petite, petite + 7, petite + 23, petite + 36],
        [petite, petite + 10, petite + 28, petite + 43]
    ]),
    4: [bidThresholds[4]],
    5: [28, 31, 33, 36].flatMap(petite => [
        [petite, petite + 7, petite + 23, petite + 36],
        [petite, petite + 10, petite + 28, petite + 43]
    ])
};

function evaluate(sample: string, thresholds: BidThresholds, reference: BidThresholds) {
    const report = tournament(rounds, sample, lineup, true, false, {
        amateur: policy({ thresholds }),
        debutant: policy({ thresholds: reference, bidNoise: beginnerBidNoise, errorPercent: beginnerErrorPercent })
    }, players);
    if (Object.values(report.violations).some(count => count !== 0)) throw new Error('Violation pendant le calibrage');
    const { mean, z } = report.comparison;
    return { thresholds, mean, z };
}

const results = grid[players].map(thresholds => {
    const result = evaluate(seed, thresholds, bidThresholds[4]);
    console.log(JSON.stringify(result));
    return result;
});
results.sort((a, b) => b.mean - a.mean);
const best = results[0]!;
const validation = evaluate(validationSeed, best.thresholds, best.thresholds);
console.log(JSON.stringify({ players, seed, validationSeed, rounds, best, validation, durationMs: performance.now() - started }));
