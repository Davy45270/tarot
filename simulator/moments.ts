export interface Moments {
    n: number;
    sum: number;
    sumSquares: number;
}

export const emptyMoments = (): Moments => ({ n: 0, sum: 0, sumSquares: 0 });

export function observe(moments: Moments, value: number) {
    moments.n++;
    moments.sum += value;
    moments.sumSquares += value * value;
}

export function summarizeMoments({ n, sum, sumSquares }: Moments, sample = false) {
    const mean = n > 0 ? sum / n : 0;
    const divisor = n - Number(sample);
    const standardDeviation = divisor > 0 ? Math.sqrt(Math.max(0, sumSquares - sum * mean) / divisor) : 0;
    return { mean, standardDeviation };
}
