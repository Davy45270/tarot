import type { PlayerCount, PlayerId } from './variants.js';

export interface CampContext {
    players: PlayerCount;
    taker: PlayerId | null;
    partner: PlayerId | null;
}

export function campOf(context: CampContext, player: PlayerId): 'attack' | 'defense' {
    return player === context.taker || player === context.partner ? 'attack' : 'defense';
}

export function roundContext(taker: PlayerId | CampContext): CampContext {
    return typeof taker === 'number' ? { players: 4, taker, partner: null } : taker;
}
