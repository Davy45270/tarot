export function summarizeDecisionTimings(timings: number[]) {
    timings.sort((a, b) => a - b);
    const percentile = (fraction: number) => timings[Math.ceil(timings.length * fraction) - 1] ?? 0;
    return {
        decisions: timings.length,
        meanDecisionMs: timings.length ? timings.reduce((sum, duration) => sum + duration, 0) / timings.length : 0,
        p50DecisionMs: percentile(0.5),
        p95DecisionMs: percentile(0.95),
        maxDecisionMs: timings.at(-1) ?? 0
    };
}
