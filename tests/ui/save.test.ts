import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import legacySession from '../fixtures/revue-12-v03.json' with { type: 'json' };
import { createGame, getLegalActions, getPlayerView, replay, type Action } from '../../src/engine/index.js';
import { deck } from '../../src/engine/cards.js';
import { seedToState, shuffle } from '../../src/engine/rng.js';
import { createStorage, saveKey } from '../../src/persistence/db.js';
import { act, example, humanView, start, step, type Session } from '../../src/ui/game/controller.js';
import { discardable } from '../../src/ui/game/discard.js';
import { defaultSettings } from "../../src/ui/game/settings.js";
import { chooseAmateur, chooseBeginner } from "../../src/ai/policy.js";

it('relit et rejoue une sauvegarde à travers une autre connexion', async () => {
    const session = example('milieu')!;
    await createStorage('rejeu').save(session);
    expect(await createStorage('rejeu').load()).toEqual({ session });
});

async function storePrerelease(name: string, session: Session) {
    await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('parties').put({
                ...session, state: { ...session.state, rulesVersion: '0.4.1' }
            }, saveKey);
        };
        request.onerror = () => { reject(new Error('Ouverture impossible', { cause: request.error })); };
        request.onsuccess = () => { request.result.close(); resolve(); };
    });
    return createStorage(name);
}

it('reprend et migre une sauvegarde 0.4.1 sans donne annulée', async () => {
    const session = example('milieu')!;
    expect(session.state.rulesVersion).toBe('0.4');
    expect(session.state.journal.some(event => event.type === 'RoundCancelled')).toBe(false);
    const storage = await storePrerelease('préversion compatible', session);
    expect(await storage.load()).toEqual({ session });
});

it('refuse une sauvegarde 0.4.1 terminée par une passe générale', async () => {
    const session = start('table-0', 1);
    let beforeLastBid = session.state;
    const actions: Action[] = [];
    for (let bid = 0; bid < session.state.players - 1; bid++) {
        const action: Action = { type: 'bid', player: beforeLastBid.turn!, bid: 'pass' };
        actions.push(action);
        beforeLastBid = replay(beforeLastBid, [action]);
    }
    const player = beforeLastBid.turn!;
    actions.push({ type: 'bid', player, bid: 'pass' });
    const current = replay(session.state, actions);
    expect(current).toMatchObject({ phase: 'bidding', completed: 0 });
    expect(current.journal).toContainEqual({ type: 'RoundCancelled', reason: 'tous-passent' });

    const state: Session['state'] = {
        ...beforeLastBid, bids: session.state.players, completed: 1, phase: 'completed', turn: null,
        journal: [
            ...beforeLastBid.journal,
            { type: 'BidSubmitted', player, bid: 'pass' },
            { type: 'RoundCancelled', reason: 'tous-passent' },
            { type: 'GameCompleted', scores: beforeLastBid.scores }
        ]
    };
    const storage = await storePrerelease('préversion divergente', {
        ...session, actions, state, acknowledged: beforeLastBid.journal.length
    });
    expect(await storage.load()).toEqual({ corrupt: true });
});

it('reprend avec le sel et les mémoires sauvegardés', async () => {
    const name = 'mémoire IA';
    const session = step(start('table-0', 4, 4, 'debutant'));
    expect(await createStorage(name).save(session)).toBe(true);
    const { session: restored } = await createStorage(name).load();
    expect(typeof restored?.aiSalt).toBe('string');
    expect(restored).toEqual(session);
    expect(step(restored!)).toEqual(step(session));
});

it('refuse une sauvegarde dont la mémoire IA d’un siège est absente', async () => {
    const name = 'siège sans mémoire IA';
    const session = start('table-0', 4);
    Reflect.deleteProperty(session.memories, 1);
    expect(await createStorage(name).save(session)).toBe(true);
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it('refuse une sauvegarde dont un mot de mémoire IA est absent', async () => {
    const name = 'mot de mémoire IA absent';
    const session = start('table-0', 4, 4, 'debutant', 'mémoire');
    Reflect.deleteProperty(session.memories[1]!, 1);
    expect(await createStorage(name).save(session)).toBe(true);
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it('refuse une sauvegarde dont une action est absente', async () => {
    const name = 'action absente';
    const session = start('table-0', 4);
    session.actions.length = 1;
    expect(await createStorage(name).save(session)).toBe(true);
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it('reprend une sauvegarde sans sel avec ses mémoires d’origine', async () => {
    const name = 'ancienne mémoire IA';
    const seed = 'table-0';
    const { aiSalt: _aiSalt, ...initial } = start(seed, 4);
    const session = { ...initial,
        memories: initial.memories.map((_, seat) => seedToState(JSON.stringify([seed, seat])))
    };
    expect(await createStorage(name).save(session)).toBe(true);
    expect(await createStorage(name).load()).toEqual({ session });
});

it('signale un sel IA de type invalide dans une sauvegarde', async () => {
    const name = 'sel invalide';
    const session = start('table-0', 4);
    const malformed = { ...session, aiSalt: 123 as unknown as string };
    expect(await createStorage(name).save(malformed)).toBe(true);
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it('reprend pendant l’écart, y compris les cartes déjà sélectionnées', async () => {
    let session = start('table-0', 4);
    for (let index = 0; index < 20; index++) {
        const view = humanView(session);
        if (view.phase === 'discard' && view.turn === 0) break;
        // Cette graine laisse la Petite au siège humain.
        session = view.turn === 0 ? act(session, { type: 'bid', player: 0, bid: 'petite' })
            : step(session);
        if (humanView(session).phase !== 'bidding') break;
    }
    const view = humanView(session);
    expect(session.state.rulesVersion).toBe('0.4');
    expect(view.phase).toBe('discard');
    expect(view.turn).toBe(0);
    expect(view.legalActions).toEqual([]);
    session = { ...session, discardSelection: discardable(view.hand).slice(0, 3) };
    await createStorage('écart').save(session);
    const { session: restored } = await createStorage('écart').load();
    expect(restored).toEqual(session);
    expect(humanView(restored!).hand).toHaveLength(24);
    const discardSelection = session.discardSelection.slice();
    Reflect.deleteProperty(discardSelection, 1);
    const storage = createStorage('sélection d’écart incomplète');
    expect(await storage.save({ ...session, discardSelection })).toBe(true);
    expect(await storage.load()).toEqual({ corrupt: true });
});

it('ignore une sauvegarde altérée par rapport au journal', async () => {
    const session = example('milieu')!;
    const name = 'corruption';
    await createStorage(name).save(session);
    const request = indexedDB.open(name);
    await new Promise<void>((resolve, reject) => {
        request.onerror = () => { reject(new Error('Lecture impossible', { cause: request.error })); };
        request.onsuccess = () => {
            const tx = request.result.transaction('parties', 'readwrite');
            tx.oncomplete = () => { resolve(); };
            tx.onabort = () => { reject(new Error('Écriture annulée', { cause: tx.error })); };
            tx.objectStore('parties').put({ ...session, state: { ...session.state, completed: 3 } }, saveKey);
        };
    });
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it('R1 Reprend et termine la sauvegarde V0.3 ouverte de l’Excuse après un chelem annoncé', async () => {
    // Session exportée avec le moteur V0.3 après une donne où tous passent.
    const name = 'ancien-format';
    const storage = createStorage(name);
    await storage.load();
    const request = indexedDB.open(name);
    await new Promise<void>((resolve, reject) => {
        request.onerror = () => { reject(new Error('Lecture impossible', { cause: request.error })); };
        request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('parties', 'readwrite');
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onabort = () => { db.close(); reject(new Error('Écriture annulée', { cause: tx.error })); };
            tx.objectStore('parties').put(legacySession, saveKey);
        };
    });
    const restored = await storage.load();
    expect(restored).not.toHaveProperty('corrupt');
    expect(restored.session?.state).toMatchObject({
        version: 2, rulesVersion: '0.3', seed: 'revue-12', announced: true,
        currentTrick: [{ player: 0, card: 'excuse' }]
    });
    let session = restored.session!;
    expect(session.actions).toEqual(legacySession.actions);
    expect(session).not.toHaveProperty('aiSalt');
    expect(session.memories).toEqual(legacySession.memories);
    const fresh = start('revue-12', 2);
    expect(fresh.state.rulesVersion).toBe('0.4');

    const legacy = createGame({ players: 4, seed: 'revue-12', rounds: 2, rulesVersion: '0.3' });
    expect(fresh.state.hands).not.toEqual(legacy.hands);
    const beforeLead = replay(legacy, session.actions.slice(0, -1));
    expect(getLegalActions({ ...beforeLead, rulesVersion: '0.4' }, 0)).not.toContainEqual(session.actions.at(-1));
    const finishRound = () => {
        const completed = session.state.completed;
        while (session.state.completed === completed) {
            const { state } = session;
            const action: Action = state.phase === 'bidding' && state.bids === 0
                ? { type: 'bid', player: state.turn!, bid: 'garde-sans' }
                : getLegalActions(state, state.turn!)[0]!;
            session = { ...session, state: replay(state, [action]), actions: [...session.actions, action] };
        }
    };
    finishRound();
    const [shuffled] = shuffle(deck, beforeLead.rng);
    expect(session.state.journal.filter(event => event.type === 'CardsDealt').at(2)).toMatchObject({
        dog: shuffled.slice(72)
    });
    finishRound();
    expect(session.state).toMatchObject({ completed: 2, phase: 'completed', rulesVersion: '0.3' });
    await storage.save(session);
    expect(await createStorage(name).load()).toEqual({ session });
});

it('signale une sauvegarde illisible si acknowledged dépasse d’un événement le journal rejoué', async () => {
    const session = example('milieu')!;
    const restored = replay(createGame({ players: 4, seed: session.state.seed, rounds: 1 }), session.actions);
    const name = 'acquittement hors journal';
    await createStorage(name).save({ ...session, acknowledged: restored.journal.length + 1 });
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it.each([3, 5] as const)('Un enregistrement à %i joueurs restaure la durée libre et la variante', async players => {
    const name = `sauvegarde-libre-${players}`;
    const initial = start(name, 'libre', players);
    const session = act(step(initial), { type: 'finish', player: 0 });
    expect(await createStorage(name).save(session)).toBe(true);
    expect(await createStorage(name).load()).toEqual({ session });
});

it('Un échec IndexedDB est signalé à chaque écriture et la file reste utilisable', async () => {
    const unavailable = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => { throw new Error('Base indisponible'); });
    const storage = createStorage('indisponible');
    unavailable.mockRestore();
    const session = start('sauvegarde', 5, 5);
    expect(await storage.save(session)).toBe(false);
    expect(await storage.load()).toEqual({ session });

    const recoverable = createStorage('transaction-annulee');
    await recoverable.load();
    const intercept = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore) {
        this.transaction.abort();
        return {} as IDBRequest<IDBValidKey>;
    });
    try {
        expect(await recoverable.save(session)).toBe(false);
        expect(await recoverable.save(session)).toBe(true);
        expect(await createStorage('transaction-annulee').load()).toEqual({ session });
    } finally {
        intercept.mockRestore();
    }
});

it('Reprend l’écart à cinq avec quatre cartes ordinaires et rejette un atout sélectionné', async () => {
    let session = start('écart-cinq-35163', 1, 5);
    while (session.state.phase === 'bidding') {
        const player = session.state.turn!;
        const action: Action = { type: 'bid', player, bid: player === 0 ? 'petite' : 'pass' };
        session = { ...session, state: replay(session.state, [action]), actions: [...session.actions, action] };
    }
    session = act(session, { type: 'call', player: 0, card: 'pique:14' });
    const view = humanView(session);
    expect(view.phase).toBe('discard');
    const ordinary = discardable(view.hand, 3);
    expect(ordinary).toHaveLength(4);
    expect(view.hand).toContain('atout:20');

    const storage = createStorage('sélection-écart-cinq');
    const selection = { ...session, discardSelection: ordinary.slice(0, 2) };
    expect(await storage.save(selection)).toBe(true);
    expect(await storage.load()).toEqual({ session: selection });
    expect(await storage.save({ ...selection, discardSelection: [...selection.discardSelection, 'atout:20'] })).toBe(true);
    expect(await storage.load()).toEqual({ corrupt: true });
});

it('refuse la branche d’un onglet périmé et recharge celle de l’autre onglet', async () => {
    const first = createStorage('onglets');
    const second = createStorage('onglets');
    const initial = start('onglets', 4);
    expect(await first.save(initial)).toBe(true);
    expect(await second.load()).toEqual({ session: initial });
    const updated = step(initial);
    expect(updated).not.toEqual(initial);
    expect(await first.save(updated)).toBe(true);
    expect(await second.save(start('autre-branche', 4))).toBe('conflict');
    expect(await second.load()).toEqual({ session: updated });
    expect(await second.save(step(updated))).toBe(true);
    expect(await first.load()).toEqual({ session: step(updated) });
});

it('accepte les écritures successives en file dans le même onglet', async () => {
    const storage = createStorage('écritures successives');
    const initial = start('écritures successives', 4);
    const updated = step(initial);
    expect(await Promise.all([storage.save(initial), storage.save(updated)])).toEqual([true, true]);
    expect(await createStorage('écritures successives').load()).toEqual({ session: updated });
});

it('Signale une sauvegarde dont le nombre d’événements acquittés est négatif', async () => {
    const session = example('milieu')!;
    const name = 'acquittement négatif';
    expect(await createStorage(name).save({ ...session, acknowledged: -1 })).toBe(true);
    expect(await createStorage(name).load()).toEqual({ corrupt: true });
});

it('T02 migre la base, conserve les paramètres après la partie et tolère les données illisibles', async () => {
    const name = 'paramètres séparés';
    const initial = start('paramètres', 'libre');
    const { level: _level, ...oldSession } = initial;
    await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => { request.result.createObjectStore('parties').put(oldSession, saveKey); };
        request.onerror = () => { reject(new Error('Ouverture impossible', { cause: request.error })); };
        request.onsuccess = () => { request.result.close(); resolve(); };
    });

    const storage = createStorage(name);
    expect(await storage.loadSettings()).toEqual(defaultSettings);
    expect(await storage.load()).toEqual({ session: initial });
    const settings = { ...defaultSettings, vitesse: 'lente', surbrillance: false, compteur: true, mode: 'direct' } as const;
    expect(await storage.saveSettings(settings)).toBe(true);
    const finished = act(initial, { type: 'finish', player: 0 });
    expect(finished.state.phase).toBe('completed');
    expect(await storage.save(finished)).toBe(true);

    const reopened = createStorage(name);
    expect(await reopened.loadSettings()).toEqual(settings);
    expect(await reopened.load()).toEqual({ session: finished });
    await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => { reject(new Error('Ouverture impossible', { cause: request.error })); };
        request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('reglages', 'readwrite');
            tx.objectStore('reglages').put({ ...settings, compteur: 'oui' }, 'preferences');
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onabort = () => { db.close(); reject(new Error('Écriture annulée', { cause: tx.error })); };
        };
    });
    expect(await reopened.loadSettings()).toEqual(defaultSettings);
    expect(await reopened.load()).toEqual({ session: finished });
});

it('T05 sauvegarde le niveau choisi et chacun des sièges IA joue selon ce niveau', async () => {
    const name = 'niveau de la partie';
    const initial = start('tarot-vitrine', 1, 4, 'debutant', 'tarot-vitrine');
    expect(await createStorage(name).save(initial)).toBe(true);
    const { session } = await createStorage(name).load();
    expect(session?.level).toBe('debutant');
    expect(start('tarot-vitrine', 1).level).toBe('amateur');

    const differentSeats = new Set<number>();
    let current = session!;
    for (let turn = 0; turn < 500 && current.state.turn !== null; turn++) {
        const seat = current.state.turn;
        const view = getPlayerView(current.state, seat);
        const [action, memory] = chooseBeginner(view, current.memories[seat]);
        const [amateur] = chooseAmateur(view, current.memories[seat]);
        if (JSON.stringify(action) !== JSON.stringify(amateur)) differentSeats.add(seat);
        current = step(current, true);
        expect(current.actions.at(-1)).toEqual(action);
        expect(current.memories[seat]).toEqual(memory);
    }
    expect(current.state.phase).toBe('completed');
    expect(differentSeats).toEqual(expect.objectContaining({ size: 4 }));
});
