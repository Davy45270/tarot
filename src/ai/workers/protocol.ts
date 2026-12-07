import type { Action, PlayerView } from '../../engine/index.js';
import type { RngState } from '../../engine/rng.js';
import type { PlayerCount } from '../../engine/variants.js';
import type { AiLevel } from '../levels.js';

export interface Position {
    view: PlayerView<PlayerCount>;
    level: AiLevel;
    memory: RngState;
}

export type Decision = [Action, RngState];

export interface AiRequest extends Position {
    id: number;
    hash: string;
    deadline: number;
}

export type AiReply = { id: number; hash: string; decision: Decision }
    | { id: number; hash: string; error: string };
