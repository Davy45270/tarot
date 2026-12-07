import type { PlayerCount } from '../../engine/index.js';

export const gameDurations = {
    3: { options: [3, 6, 9, 15], defaultRounds: 3 },
    4: { options: [1, 4, 8, 16], defaultRounds: 4 },
    5: { options: [5, 10, 15], defaultRounds: 5 }
} as const satisfies Record<PlayerCount, { options: readonly number[]; defaultRounds: number }>;
