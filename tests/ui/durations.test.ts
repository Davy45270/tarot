import { expect, test } from 'vitest';
import { gameDurations } from '../../src/ui/game/durations.js';

test('propose les durées et la valeur par défaut de chaque variante', () => {
    expect(gameDurations).toEqual({
        3: { options: [3, 6, 9, 15], defaultRounds: 3 },
        4: { options: [1, 4, 8, 16], defaultRounds: 4 },
        5: { options: [5, 10, 15], defaultRounds: 5 }
    });
});
