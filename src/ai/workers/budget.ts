import { aiLevels, type AiLevel } from '../levels.js';

export interface Battery {
    readonly level: number;
    readonly charging: boolean;
}

export interface BatterySource {
    getBattery?: () => Promise<Battery>;
}

// Même origine temporelle absolue côté fenêtre et côté Worker.
// oxlint-disable-next-line eslint/no-restricted-globals -- Horloge de transport, injectée dans la politique.
export const decisionClock = () => performance.timeOrigin + performance.now();

export function decisionDeadline(level: AiLevel, now: () => number, battery?: Battery): number {
    return now() + aiLevels[level].budgetMs / (battery && battery.level < 0.2 && !battery.charging ? 2 : 1);
}
