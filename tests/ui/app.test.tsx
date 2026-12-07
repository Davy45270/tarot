// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { getPlayerView } from '../../src/engine/index.js';
import { cardLabel } from '../../src/ui/cards/cards.js';
import * as controller from '../../src/ui/game/controller.js';
import { defaultSettings, type Settings } from '../../src/ui/game/settings.js';
import { TestAiWorker } from '../fixtures/ai-worker.js';
import { App } from '../../src/ui/screens/App.js';

const storage = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(),
    loadSettings: vi.fn(async () => defaultSettings),
    saveSettings: vi.fn(async (_settings: Readonly<Settings>) => true) }));
vi.mock('../../src/persistence/db.js', () => ({ createStorage: () => storage }));

it('T14 Suspend le tour automatique en arrière-plan et reprend au retour', async () => {
    const session = controller.start('mesure-17', 1, 3);
    storage.load.mockReset().mockResolvedValue({ session });
    storage.save.mockReset().mockResolvedValue(true);
    const workers: TestAiWorker[] = [];
    class Worker extends TestAiWorker {
        constructor() { super(); workers.push(this); }
    }
    let visibility: DocumentVisibilityState = 'visible';
    const state = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.stubGlobal('Worker', Worker);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => { root.render(<App/>); });
        await act(async () => { host.querySelector<HTMLButtonElement>('.resume')!.click(); });
        const changeVisibility = (next: DocumentVisibilityState) => {
            visibility = next;
            document.dispatchEvent(new Event('visibilitychange'));
        };
        expect(workers).toHaveLength(1);
        expect(workers[0]!.requests[0]?.view).toEqual(getPlayerView(session.state, 1));
        // Le navigateur peut être masqué avant de notifier le changement.
        visibility = 'hidden';
        await act(async () => {
            workers[0]!.reply();
            await vi.advanceTimersByTimeAsync(420);
        });
        expect(storage.save).not.toHaveBeenCalled();

        changeVisibility('visible');
        expect(workers).toHaveLength(2);
        changeVisibility('hidden');
        expect(workers[1]!.terminated).toBe(true);
        await act(async () => {
            workers[1]!.reply();
            await vi.advanceTimersByTimeAsync(1000);
        });
        expect(storage.save).not.toHaveBeenCalled();

        changeVisibility('visible');
        const { id: _first, deadline: _firstDeadline, ...first } = workers[0]!.requests[0]!;
        const { id: _last, deadline: _lastDeadline, ...last } = workers[2]!.requests[0]!;
        expect(last).toEqual(first);
        await act(async () => {
            workers[2]!.reply();
            await vi.advanceTimersByTimeAsync(420);
        });
        expect(storage.save).toHaveBeenCalledWith(controller.step(session));
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
        vi.useRealTimers();
        vi.unstubAllGlobals();
        state.mockRestore();
    }
});

it.each([200, 650])('T13 Attend max(animation, calcul de %i ms) depuis le même départ', async computeMs => {
    const session = controller.start('mesure-17', 1, 3, 'confirme');
    storage.load.mockReset().mockResolvedValue({ session });
    storage.save.mockReset().mockResolvedValue(true);
    const posted = vi.fn();
    class Worker extends TestAiWorker {
        override postMessage(request: Parameters<TestAiWorker['postMessage']>[0]) {
            super.postMessage(request);
            posted();
            setTimeout(() => this.reply(), computeMs);
        }
    }
    vi.stubGlobal('Worker', Worker);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => { root.render(<App/>); });
        await act(async () => { host.querySelector<HTMLButtonElement>('.resume')!.click(); });
        expect(posted).toHaveBeenCalledTimes(1);
        const appliedAt = Math.max(420, computeMs);
        await act(async () => { await vi.advanceTimersByTimeAsync(appliedAt - 1); });
        expect(storage.save).not.toHaveBeenCalled();
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        expect(storage.save).toHaveBeenCalledExactlyOnceWith(controller.step(session));
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    }
});

it('Annonce la reprise de la sauvegarde après un conflit entre onglets', async () => {
    const current = controller.example('score')!;
    storage.load.mockReset().mockResolvedValueOnce({}).mockResolvedValueOnce({ session: current });
    storage.save.mockReset().mockResolvedValueOnce('conflict');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => { root.render(<App/>); });
        await act(async () => { host.querySelector<HTMLButtonElement>('.primary')!.click(); });
        expect(storage.load).toHaveBeenCalledTimes(2);
        expect(host.querySelector('h1')?.textContent).toBe('Partie terminée');
        expect(host.querySelector('[role=status]')?.textContent).toBe('Partie mise à jour depuis un autre onglet.');
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
        vi.unstubAllGlobals();
    }
});

it.each([true, 'conflict'] as const)('Garde six sélections et les affiche après sauvegarde (%s)', async result => {
    let session = controller.start('table-0', 4);
    while (session.state.phase === 'bidding') {
        session = session.state.turn === 0 ? controller.act(session, { type: 'bid', player: 0, bid: 'petite' })
            : controller.step(session);
    }
    expect(session.state).toMatchObject({ phase: 'discard', turn: 0 });
    session = { ...session, acknowledged: session.state.journal.length };
    await withApp(session, async host => {
        const firstWrite = Promise.withResolvers<boolean | 'conflict'>();
        const validation = Promise.withResolvers<boolean>();
        storage.save.mockReturnValueOnce(firstWrite.promise);
        for (let index = 1; index < 6; index++) storage.save.mockResolvedValueOnce(true);
        storage.save.mockReturnValueOnce(validation.promise);

        const buttons = [...host.querySelectorAll<HTMLButtonElement>('[data-testid=hand-card][data-jouable=oui]')].slice(0, 6);
        expect(buttons).toHaveLength(6);
        const cards = controller.humanView(session).hand;
        const expected = buttons.map(button => cards.find(card => cardLabel(card) === button.getAttribute('aria-label'))!);
        for (const button of buttons) await act(async () => { button.click(); });
        const validate = host.querySelector<HTMLButtonElement>('.player-controls .primary')!;
        expect(validate.textContent).toBe('Valider l’écart · 0/6');
        expect(validate.disabled).toBe(true);
        expect(buttons.every(button => button.getAttribute('aria-pressed') === 'false')).toBe(true);
        expect(storage.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ discardSelection: expected.slice(0, 1) }));

        await act(async () => { firstWrite.resolve(result); });
        if (result === 'conflict') {
            expect(host.querySelector('.player-controls .primary')?.textContent).toBe('Valider l’écart · 0/6');
            expect(storage.load).toHaveBeenCalledTimes(2);
            expect(storage.save).toHaveBeenCalledTimes(1);
            expect(host.querySelector('[role=status]')?.textContent).toBe('Partie mise à jour depuis un autre onglet.');
        } else {
            expect(storage.save.mock.calls.map(([saved]) => saved.discardSelection))
                .toEqual(expected.map((_, index) => expected.slice(0, index + 1)));
            expect(validate.textContent).toBe('Valider l’écart · 6/6');
            expect(buttons.every(button => button.getAttribute('aria-pressed') === 'true')).toBe(true);
            await act(async () => { validate.click(); });
            expect(validate.disabled).toBe(true);
            expect(storage.save).toHaveBeenCalledTimes(7);
            expect(storage.save.mock.lastCall?.[0].actions.at(-1)).toEqual({ type: 'discard', player: 0, cards: expected });
            expect(validate.isConnected).toBe(true);
            await act(async () => { validation.resolve(true); });
            expect(validate.isConnected).toBe(false);
        }
    });
});

async function withApp(
    session: controller.Session | undefined,
    check: (host: HTMLElement) => Promise<void>,
    settings = defaultSettings
) {
    storage.load.mockReset().mockResolvedValue({ session });
    storage.save.mockReset().mockResolvedValue(true);
    storage.loadSettings.mockResolvedValueOnce(settings);
    storage.saveSettings.mockClear();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => { root.render(<App/>); });
        if (session) await clickButton(host, 'Reprendre la partie');
        await check(host);
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
        vi.unstubAllGlobals();
    }
}

async function clickButton(host: HTMLElement, label: string) {
    const button = [...host.querySelectorAll('button')].find(button => button.textContent === label);
    expect(button, label).toBeDefined();
    await act(async () => { button!.click(); });
}

function handCard(host: HTMLElement, playable: boolean) {
    const card = host.querySelector<HTMLButtonElement>(`[data-jouable="${playable ? 'oui' : 'non'}"]`);
    expect(card).not.toBeNull();
    return card!;
}

it('T01 ouvre les paramètres depuis l’accueil et propose la configuration de la nouvelle partie', async () => {
    await withApp(undefined, async host => {
        expect([...host.querySelectorAll('.player-count button')].map(button => button.textContent)).toEqual([
            '3 joueurs', '4 joueurs', '5 joueurs'
        ]);
        const select = (name: string) => [...host.querySelectorAll('select')].find(
            control => control.labels?.[0]?.firstChild?.textContent?.trim() === name
        )!;
        for (const [players, durations] of [[3, ['3', '6', '9', '15']], [4, ['1', '4', '8', '16']], [5, ['5', '10', '15']]] as const) {
            await clickButton(host, `${players} joueurs`);
            expect([...select('Nombre de donnes').options].map(option => option.value)).toEqual([...durations, 'libre']);
        }
        expect(select('Difficulté').value).toBe('amateur');
        expect([...select('Difficulté').options].map(option => option.textContent)).toEqual(['Débutant', 'Amateur', 'Confirmé', 'Expert', 'Maître']);
        expect(select('Vitesse des animations').value).toBe('normale');
        expect([...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].map(input => input.checked))
            .toEqual([true, false]);
        await clickButton(host, 'Paramètres');
        expect(host.querySelector('h1')?.textContent).toBe('Paramètres');
        await clickButton(host, 'Retour à l’accueil');
        expect(host.querySelector('[aria-pressed=true]')?.textContent).toBe('5 joueurs');
    });
});

it('T03 applique un changement depuis le menu au prochain coup de la même partie', async () => {
    const session = controller.example('milieu')!;
    await withApp(session, async host => {
        const card = handCard(host, true).getAttribute('aria-label');
        const trick = host.querySelector('.trick')!.innerHTML;
        await clickButton(host, 'Menu');
        await clickButton(host, 'Paramètres');
        await act(async () => { host.querySelector<HTMLInputElement>('input[value=direct]')!.click(); });
        expect(storage.saveSettings).toHaveBeenLastCalledWith({ ...defaultSettings, mode: 'direct' });
        await clickButton(host, 'Retour à la table');
        expect(host.querySelector('.trick')!.innerHTML).toBe(trick);
        expect(handCard(host, true).getAttribute('aria-label')).toBe(card);
        expect(storage.save).not.toHaveBeenCalled();
        await act(async () => { handCard(host, true).click(); });
        expect(storage.save.mock.lastCall?.[0]?.actions).toHaveLength(session.actions.length + 1);
    });
});

it('T04 cadence l’IA et le ramassage avec quatre vitesses et le mouvement réduit', async () => {
    const delays = [
        ['instantanee', 0, 0],
        ['rapide', 160, 300],
        ['normale', 420, 760],
        ['lente', 800, 1250]
    ] as const;
    vi.useFakeTimers();
    try {
        for (const [vitesse, turn, collect] of delays) {
            await withApp(controller.start('mesure-17', 1, 3), async () => {
                if (turn) {
                    await act(async () => { await vi.advanceTimersByTimeAsync(turn - 1); });
                    expect(storage.save).not.toHaveBeenCalled();
                }
                await act(async () => { await vi.advanceTimersByTimeAsync(turn ? 1 : 0); });
                expect(storage.save).toHaveBeenCalledTimes(1);
            }, { ...defaultSettings, vitesse });
            await withApp(controller.example('pli-complet'), async host => {
                expect(Boolean(host.querySelector('[class*=collect-]'))).toBe(collect > 0);
                if (collect) {
                    await act(async () => { await vi.advanceTimersByTimeAsync(collect - 1); });
                    expect(host.querySelector('.trick-result')).not.toBeNull();
                }
                await act(async () => { await vi.advanceTimersByTimeAsync(collect ? 1 : 0); });
                expect(host.querySelector('.trick-result')).toBeNull();
            }, { ...defaultSettings, vitesse });
        }
        const media = vi.spyOn(window, 'matchMedia').mockImplementation(() =>
            Object.assign(new EventTarget(), { matches: true, media: '(prefers-reduced-motion: reduce)', onchange: null,
                addListener() {}, removeListener() {} }));
        try {
            await withApp(controller.start('mesure-17', 1, 3), async () => {
                await act(async () => { await vi.advanceTimersByTimeAsync(159); });
                expect(storage.save).not.toHaveBeenCalled();
                await act(async () => { await vi.advanceTimersByTimeAsync(1); });
                expect(storage.save).toHaveBeenCalledTimes(1);
            }, { ...defaultSettings, vitesse: 'lente' });
            await withApp(controller.example('pli-complet'), async host => {
                expect(host.querySelector('.trick-result')).not.toBeNull();
                expect(host.querySelector('[class*=collect-]')).toBeNull();
                await act(async () => { await vi.advanceTimersByTimeAsync(299); });
                expect(host.querySelector('.trick-result')).not.toBeNull();
                await act(async () => { await vi.advanceTimersByTimeAsync(1); });
                expect(host.querySelector('.trick-result')).toBeNull();
            }, { ...defaultSettings, vitesse: 'lente' });
        } finally {
            media.mockRestore();
        }
    } finally {
        vi.useRealTimers();
    }
});

it('T06 laisse appuyer sur une carte interdite et annonce le refus sans la jouer', async () => {
    await withApp(controller.example('milieu'), async host => {
        const forbidden = handCard(host, false);
        expect(forbidden.disabled).toBe(false);
        expect(forbidden.closest('.hand-plain')).not.toBeNull();
        await act(async () => { forbidden.click(); });
        expect(host.querySelector('[role=status]')?.textContent).toBe('Carte non autorisée');
        expect(storage.save).not.toHaveBeenCalled();
    }, { ...defaultSettings, surbrillance: false });
});

it('T08 joue en un appui en mode direct et refuse une carte interdite', async () => {
    const session = controller.example('milieu')!;
    await withApp(session, async host => {
        await act(async () => { handCard(host, false).click(); });
        expect(storage.save).not.toHaveBeenCalled();
        const card = handCard(host, true);
        const expected = controller.humanView(session).hand.find(value => cardLabel(value) === card.getAttribute('aria-label'));
        await act(async () => { card.click(); });
        expect(storage.save.mock.lastCall?.[0]?.actions.at(-1)).toEqual({ type: 'play', player: 0, card: expected });
    }, { ...defaultSettings, mode: 'direct', surbrillance: false });
});

it('T17 place les contrôles étiquetés et l’action de retour dans une feuille plein écran', async () => {
    await withApp(undefined, async host => {
        await clickButton(host, 'Paramètres');
        const sheet = host.querySelector('main.sheet.settings-sheet')!;
        expect(sheet).not.toBeNull();
        const controls = [...sheet.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select, input')];
        expect(controls).toHaveLength(10);
        for (const control of controls) expect(control.labels?.[0]?.textContent?.trim()).toBeTruthy();
        expect(sheet.querySelector('footer button')?.textContent).toBe('Retour à l’accueil');
        await clickButton(host, 'Retour à l’accueil');
        expect(host.querySelector('main[class~="home"] h1')?.textContent).toBe('OpenCade Tarot');
    });
});

it('T18 garde la confirmation, la surbrillance et le compteur masqué par défaut', async () => {
    await withApp(undefined, async host => {
        await clickButton(host, 'Nouvelle partie');
        expect(storage.save.mock.calls[0]?.[0]).toMatchObject({
            level: 'amateur', actions: [], state: { players: 4, rounds: 4 }
        });
        expect(storage.saveSettings).not.toHaveBeenCalled();
    });
    const session = controller.example('milieu')!;
    await withApp(session, async host => {
        expect(handCard(host, false).getAttribute('aria-disabled')).toBe('true');
        expect(host.querySelector('.trump-counter')).toBeNull();
        const card = handCard(host, true);
        await act(async () => { card.click(); });
        expect(card.getAttribute('aria-pressed')).toBe('true');
        expect(storage.save).not.toHaveBeenCalled();
        await clickButton(host, 'Jouer');
        expect(storage.save.mock.lastCall?.[0]?.actions).toHaveLength(session.actions.length + 1);
    });
});

it('démarre une partie de huit donnes quand cette durée est sélectionnée', async () => {
    await withApp(undefined, async host => {
        const duration = host.querySelector<HTMLOptionElement>('option[value="8"]')!.closest('select')!;
        await act(async () => {
            duration.value = '8';
            duration.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await clickButton(host, 'Nouvelle partie');
        expect(storage.save.mock.calls[0]?.[0]).toMatchObject({ state: { players: 4, rounds: 8 } });
    });
});
