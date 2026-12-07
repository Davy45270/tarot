import { defaultAiLevel, isAiLevel } from '../ai/levels.js';
import { isPlayerCount, variant, type PlayerCount } from '../engine/variants.js';
import type { RngState } from '../engine/rng.js';
import { createGame, replay, type GameState, type RoundScore } from '../engine/index.js';
import { humanView, type Session } from '../ui/game/controller.js';
import { discardable } from '../ui/game/discard.js';
import { defaultSettings, readSettings, type Settings } from '../ui/game/settings.js';

export const databaseName = 'opencade-tarot';
const storeName = 'parties';
const settingsStore = 'reglages';
const settingsKey = 'preferences';
export const saveKey = 'courante';

function openDb(name: string): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        let blocked = false;
        const request = indexedDB.open(name, 2);
        request.onupgradeneeded = event => {
            if (event.oldVersion < 1) request.result.createObjectStore(storeName);
            request.result.createObjectStore(settingsStore);
        };
        request.onsuccess = () => {
            if (blocked) request.result.close();
            else {
                request.result.onversionchange = () => { request.result.close(); };
                resolve(request.result);
            }
        };
        request.onerror = () => { reject(new Error('IndexedDB indisponible', { cause: request.error })); };
        request.onblocked = () => {
            blocked = true;
            reject(new Error('Sauvegarde bloquée'));
        };
    });
}

function isDenseArray(value: unknown): value is readonly unknown[] {
    if (!Array.isArray(value)) return false;
    for (let index = 0; index < value.length; index++) {
        if (!Object.hasOwn(value, index)) return false;
    }
    return true;
}

function validMemory(memory: unknown): memory is RngState {
    return isDenseArray(memory) && memory.length === 4 && memory.some(Boolean)
        && memory.every((word: unknown) => typeof word === 'number' && Number.isInteger(word)
            && word >= 0 && word <= 0xffffffff);
}

function withoutPartner(score: RoundScore) {
    const { partner: _partner, ...legacy } = score;
    return legacy;
}

function legacyState(state: GameState<PlayerCount>) {
    const { rulesVersion: _rulesVersion, players: _players, calledCard: _calledCard, partner: _partner, ...rest } = state;
    return {
        ...rest, version: 1,
        lastScore: rest.lastScore && withoutPartner(rest.lastScore),
        journal: rest.journal.map(event => event.type === 'RoundScored'
            ? { ...event, score: withoutPartner(event.score) } : event)
    };
}

function validate(value: unknown): Session | undefined {
    try {
        if (typeof value !== 'object' || value === null || !('version' in value) || value.version !== 1) return;
        const saved = value as Session;
        const { seed, rounds } = saved.state;
        const version: number = saved.state.version;
        const players = version === 1 ? 4 : saved.state.players;
        if (!isPlayerCount(players) || typeof seed !== 'string'
            || (rounds !== 'libre' && (!Number.isSafeInteger(rounds) || rounds < 1))) return;
        if (!isDenseArray(saved.memories) || saved.memories.length !== players || !saved.memories.every(validMemory)) return;
        if (saved.aiSalt !== undefined && typeof saved.aiSalt !== 'string') return;
        const savedRules: unknown = version === 1 ? '0.3' : saved.state.rulesVersion;
        const rulesVersion = savedRules === '0.4.1' ? '0.4' : savedRules;
        if (rulesVersion !== '0.3' && rulesVersion !== '0.4') return;
        if (!isDenseArray(saved.actions)) return;
        const restored = replay(createGame({ players, seed, rounds, rulesVersion }), saved.actions);
        const expected = version === 1 ? legacyState(restored)
            : savedRules === '0.4.1' ? { ...restored, rulesVersion: savedRules } : restored;
        if (JSON.stringify(expected) !== JSON.stringify(saved.state)
            || !Number.isInteger(saved.acknowledged) || saved.acknowledged < 0
            || saved.acknowledged > restored.journal.length) return;
        const view = humanView({ ...saved, state: restored });
        const selection = saved.discardSelection;
        const { dogSize } = variant(players);
        if (!isDenseArray(selection) || selection.length > dogSize || new Set(selection).size !== selection.length
            || selection.length > 0 && (view.phase !== 'discard' || view.turn !== 0
                || !selection.every(card => discardable(view.hand, dogSize).includes(card)))) return;
        const { revision: _revision, ...session } = saved as Session & { revision?: number };
        return { ...session, level: isAiLevel(session.level) ? session.level : defaultAiLevel, state: restored };
    } catch {
        return undefined;
    }
}

function revisionOf(stored: unknown): number | undefined {
    if (stored === undefined) return undefined;
    if (typeof stored === 'object' && stored !== null && 'revision' in stored
        && typeof stored.revision === 'number' && Number.isSafeInteger(stored.revision)
        && stored.revision >= 0) return stored.revision;
    return 0;
}

export function createStorage(name = databaseName) {
    const connection = openDb(name).catch(() => undefined);
    let revision: number | undefined;
    let memory: Session | undefined;
    let queue = Promise.resolve();
    let settingsQueue = Promise.resolve();
    return {
        async loadSettings(): Promise<Readonly<Settings>> {
            await settingsQueue;
            const db = await connection;
            if (!db) return defaultSettings;
            return new Promise<Readonly<Settings>>((resolve, reject) => {
                const tx = db.transaction(settingsStore);
                const request = tx.objectStore(settingsStore).get(settingsKey);
                request.onsuccess = () => { resolve(readSettings(request.result)); };
                tx.onabort = () => { reject(new Error('Lecture des paramètres annulée', { cause: tx.error })); };
            }).catch(() => defaultSettings);
        },
        saveSettings(settings: Readonly<Settings>): Promise<boolean> {
            const write = settingsQueue.then(async () => {
                const db = await connection;
                if (!db) return false;
                return new Promise<boolean>((resolve, reject) => {
                    const tx = db.transaction(settingsStore, 'readwrite');
                    tx.oncomplete = () => { resolve(true); };
                    tx.onabort = () => { reject(new Error('Écriture des paramètres annulée', { cause: tx.error })); };
                    tx.objectStore(settingsStore).put(settings, settingsKey);
                });
            }).catch(() => false);
            settingsQueue = write.then(() => {});
            return write;
        },
        async load(): Promise<{ session?: Session; corrupt?: true }> {
            await queue;
            const db = await connection;
            let stored: unknown = memory;
            if (db) {
                try {
                    stored = await new Promise<unknown>((resolve, reject) => {
                        const tx = db.transaction(storeName);
                        const request = tx.objectStore(storeName).get(saveKey);
                        tx.onabort = () => { reject(new Error('Lecture annulée', { cause: tx.error })); };
                        request.onsuccess = () => { resolve(request.result); };
                        request.onerror = () => { reject(new Error('IndexedDB indisponible', { cause: request.error })); };
                    });
                    revision = revisionOf(stored);
                } catch {
                    // La dernière session en mémoire reste disponible si la lecture échoue.
                }
            }
            if (stored === undefined) return {};
            const session = validate(stored);
            return session ? { session } : { corrupt: true };
        },
        save(session: Session): Promise<boolean | 'conflict'> {
            const write = queue.then(async () => {
                const db = await connection;
                if (!db) {
                    memory = session;
                    return false;
                }
                const nextRevision = (revision ?? 0) + 1;
                const saved = await new Promise<boolean>((resolve, reject) => {
                    const tx = db.transaction(storeName, 'readwrite');
                    const store = tx.objectStore(storeName);
                    const read = store.get(saveKey);
                    let matches = false;
                    tx.oncomplete = () => { resolve(matches); };
                    tx.onabort = () => { reject(new Error('Écriture annulée', { cause: tx.error })); };
                    read.onsuccess = () => {
                        matches = revisionOf(read.result) === revision;
                        if (matches) store.put({ ...session, revision: nextRevision }, saveKey);
                    };
                });
                memory = undefined;
                if (!saved) return 'conflict' as const;
                revision = nextRevision;
                return true;
            }).catch(() => {
                memory = session;
                return false;
            });
            queue = write.then(() => {});
            return write;
        }
    };
}
