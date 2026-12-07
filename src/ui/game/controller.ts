import { aiLevels, defaultAiLevel, type AiLevel } from '../../ai/levels.js';
import type { Decision } from '../../ai/workers/protocol.js';
import { applyAction, createGame, getPlayerView } from '../../engine/index.js';
import type { Action, Card, GameState, PlayerView, Rounds } from '../../engine/index.js';
import { seedToState, type RngState } from '../../engine/rng.js';
import { variant, type PlayerCount } from '../../engine/variants.js';

export interface Session {
    version: 1;
    level: AiLevel;
    state: GameState<PlayerCount>;
    actions: Action[];
    memories: RngState[];
    aiSalt?: string;
    acknowledged: number;
    discardSelection: Card[];
}

export function start(seed: string, rounds: Rounds, players: PlayerCount = 4, level = defaultAiLevel,
    aiSalt = crypto.getRandomValues(new Uint32Array(4)).join('-')): Session {
    return {
        version: 1, level, state: createGame({ players, seed, rounds }), actions: [],
        aiSalt, memories: variant(players).seats.map(seat => seedToState(JSON.stringify([aiSalt, seat]))),
        acknowledged: 0, discardSelection: []
    };
}

export function humanView({ state }: Session): PlayerView<PlayerCount> {
    return getPlayerView(state, 0);
}

function advance(session: Session, action: Action, memories = session.memories): Session {
    const result = applyAction(session.state, action);
    if (!result.ok) return session;
    return {
        ...session, state: result.state, actions: [...session.actions, action], memories,
        acknowledged: session.state.journal.length, discardSelection: []
    };
}

export function act(session: Session, action: Action): Session {
    return action.player === 0 ? advance(session, action) : session;
}

export function step(session: Session, automateHuman = false): Session {
    const seat = session.state.turn;
    if (seat === null || (seat === 0 && !automateHuman)) return session;
    return applyDecision(session, aiLevels[session.level].create()(getPlayerView(session.state, seat), session.memories[seat]));
}

export function applyDecision(session: Session, [action, memory]: Decision): Session {
    if (action.player !== session.state.turn) return session;
    return advance(session, action, session.memories.map((previous, player) => player === action.player ? memory : previous));
}

export function example(kind: string, players: PlayerCount = 4, aiSalt?: string): Session | undefined {
    if (!['encheres', 'premier-pli', 'milieu', 'pli-complet', 'score'].includes(kind)) return undefined;
    for (let attempt = 0; attempt < (players === 4 ? 1 : 100); attempt++) {
        const seed = attempt === 0 ? 'tarot-vitrine' : `tarot-vitrine-${attempt}`;
        const session = examplePosition(kind, start(seed, 1, players, defaultAiLevel, aiSalt));
        if (session) return session;
    }
    throw new Error('Exemple introuvable');
}

function examplePosition(kind: string, initial: Session): Session | undefined {
    let session = initial;
    for (let index = 0; index < 500; index++) {
        const view = humanView(session);
        const round = roundEvents(view);
        const tricks = round.filter(event => event.type === 'TrickCompleted').length;
        if (kind === 'pli-complet' && tricks === 9) {
            return { ...session, acknowledged: view.journal.findLastIndex(event => event.type === 'TrickCompleted') };
        }
        const ready = kind === 'encheres' ? view.legalActions.length === 5 && view.legalActions.every(action => action.type === 'bid')
            : kind === 'premier-pli' || kind === 'milieu' ? view.phase === 'playing' && view.turn === 0
                && tricks === (kind === 'premier-pli' ? 0 : 8)
                && (view.players === 4 || view.currentTrick.length === view.players - 1)
                : view.phase === 'completed';
        if (ready) return { ...session, acknowledged: kind === 'score'
            ? view.journal.findLastIndex(event => event.type === 'RoundScored') : view.journal.length };
        if (view.phase === 'completed') return undefined;
        // La vitrine des enchères présente le menu complet après les passes précédentes.
        session = kind === 'encheres' && view.phase === 'bidding' && view.turn !== null && view.turn !== 0
            ? advance(session, { type: 'bid', player: view.turn, bid: 'pass' })
            : step(session, true);
    }
    return undefined;
}

export function roundEvents(view: PlayerView<PlayerCount>) {
    return view.journal.slice(view.journal.findLastIndex(event => event.type === 'RoundStarted'));
}

export const pending = (view: PlayerView<PlayerCount>, acknowledged: number) =>
    view.journal.map((event, index) => ({ event, index })).find(({ event, index }) =>
        index >= acknowledged && (event.type === 'RoundCancelled' || event.type === 'DogRevealed'
            || event.type === 'PartnerCardCalled' && event.player !== 0
            || event.type === 'DiscardValidated' && event.trumps.length > 0
            || event.type === 'SlamDeclared' || event.type === 'HandfulDeclared'
            || event.type === 'TrickCompleted' || event.type === 'RoundScored'));
