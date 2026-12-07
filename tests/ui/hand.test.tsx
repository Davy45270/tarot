// @vitest-environment happy-dom
import { act as renderAct } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { applyAction, createGame, getPlayerView, variant, type Action, type PlayerCount, type PlayerView } from '../../src/engine/index.js';
import { deck, isKing, isTrump } from '../../src/engine/cards.js';
import { cardLabel } from '../../src/ui/cards/cards.js';
import { act, example, humanView, pending, start, step } from '../../src/ui/game/controller.js';
import { defaultSettings } from '../../src/ui/game/settings.js';
import { Table } from '../../src/ui/table/Table.js';

function renderTable(view: PlayerView<PlayerCount>, notice?: ReturnType<typeof pending>) {
    const host = document.createElement('div');
    const noop = () => {};
    host.innerHTML = renderToStaticMarkup(<Table view={view} notice={notice} discard={[]} instant
        selectDiscard={noop} submit={noop} continueNotice={noop} menu={noop} scores={noop}/>);
    return host;
}

function renderHand(view: PlayerView<PlayerCount>) {
    return [...renderTable(view).querySelectorAll('[data-testid=hand-card]')];
}

it('affiche les cumuls signés en points et conserve l’ordre des sièges', () => {
    const view = humanView(example('milieu')!);
    const table = renderTable({ ...view, scores: [-211, 72, 70, 69] });
    expect([...table.querySelectorAll('.table-scores li')].map(entry => entry.textContent))
        .toEqual(['Vous −105,5', 'Est +36', 'Nord +35', 'Ouest +34,5']);
});

it('marque les cartes jouables selon la phase et les actions légales du joueur', () => {
    const bidding = humanView(example('encheres')!);
    expect(bidding.phase).toBe('bidding');
    const biddingCards = renderHand(bidding);
    expect(biddingCards).toHaveLength(bidding.hand.length);
    expect(biddingCards.map(card => card.getAttribute('data-jouable'))).toEqual(bidding.hand.map(() => 'non'));

    const playing = humanView(example('milieu')!);
    expect(playing.phase).toBe('playing');
    expect(playing.turn).toBe(0);
    const legal = playing.legalActions.flatMap(action => action.type === 'play' ? [cardLabel(action.card)] : []);
    expect(legal.length).toBeGreaterThan(0);
    expect(legal.length).toBeLessThan(playing.hand.length);
    const playingCards = renderHand(playing);
    expect(playingCards).toHaveLength(playing.hand.length);
    expect(playingCards.filter(card => card.getAttribute('data-jouable') === 'oui')
        .map(card => card.getAttribute('aria-label')).sort()).toEqual(legal.sort());
    expect(playingCards.filter(card => card.getAttribute('data-jouable') === 'non'))
        .toHaveLength(playing.hand.length - legal.length);
});

it('Un appel humain propose les cartes légales et un appel adverse annonce la carte sans dévoiler le partenaire', () => {
    const { state } = start('appel', 5, 5);
    const card = 'coeur:14';
    const calling = { ...state, phase: 'call', taker: 0, contract: 'garde-sans', turn: 0 } as const;
    const view = getPlayerView(calling, 0);
    const controls = renderTable(view).querySelectorAll('.call-controls button');
    const expected = view.legalActions.flatMap(action => action.type === 'call' ? [cardLabel(action.card)] : []);
    // Le texte du bouton inclut aussi les indices dessinés dans le SVG : on compare son nom accessible et sa légende.
    expect([...controls].map(button => button.getAttribute('aria-label'))).toEqual(expected);
    expect([...controls].map(button => button.querySelector('span')?.textContent)).toEqual(expected);
    expect(controls.length).toBeGreaterThan(0);
    expect([...controls].every(button => button.querySelector('svg'))).toBe(true);

    const aiCall = applyAction({ ...calling, taker: 1, turn: 1 }, { type: 'call', player: 1, card });
    expect(aiCall.ok).toBe(true);
    if (!aiCall.ok) throw new Error(aiCall.error);
    const after = getPlayerView(aiCall.state, 0);
    const notice = pending(after, state.journal.length);
    const announced = renderTable(after, notice);
    expect(announced.querySelector('.notice')?.textContent).toBe('Est appelle le roi de cœurContinuer');
    expect(announced.querySelector('.contract')?.textContent).toContain('Appel · Roi de cœur');
    expect(announced.textContent).not.toContain('Partenaire');
    expect(announced.textContent).not.toContain('Seul');

    const revealed = (partner: 2 | null) => renderTable({
        ...after, phase: 'playing', partner,
        journal: [...after.journal, { type: 'CardPlayed', player: partner ?? 1, card }]
    });
    expect(revealed(2).querySelector('[data-siege="2"]')?.textContent).toContain('Partenaire');
    expect(revealed(null).querySelector('.contract')?.textContent).toContain('Seul');
});

it('Conserve le partenaire au ramassage du dernier pli à cinq puis l’efface à la donne suivante', () => {
    let session = start('revue-0', 5, 5, 'amateur', 'revue-0');
    let before = session;
    for (let turn = 0; turn < 100 && session.state.completed === 0; turn++) {
        before = session;
        session = step(session, true);
    }

    const previousView = humanView(before);
    expect(previousView.partner).toBe(1);
    const view = humanView(session);
    expect(view.completed).toBe(1);
    expect(view.partner).toBeUndefined();
    const notice = pending(view, session.acknowledged);
    expect(notice?.event.type).toBe('TrickCompleted');

    const collecting = renderTable(view, notice);
    const summary = collecting.querySelector('.contract')?.textContent;
    expect(summary).toContain('Donne 1/5 · Pli 15/15');
    expect(summary).toContain('Appel ·');
    expect(summary).toBe(renderTable(previousView).querySelector('.contract')?.textContent);
    expect(collecting.querySelector('[data-siege="1"] small')?.textContent).toBe('Partenaire');

    const nextDeal = renderTable(view, pending(view, view.journal.length));
    expect(nextDeal.querySelector('.contract')?.textContent).toBe('EnchèresDonne 2/5');
    expect(nextDeal.textContent).not.toContain('Partenaire');
});

function announcedSlam() {
    let state = createGame({ players: 4, seed: 'chelem annoncé' });
    const apply = (action: Action) => {
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(result.error);
        state = result.state;
    };
    while (state.phase === 'bidding') {
        const player = state.turn!;
        apply({ type: 'bid', player, bid: player === 0 ? 'garde-sans' : 'pass' });
    }
    const acknowledged = state.journal.length;
    apply({ type: 'slam', player: 0, announce: true });
    return { view: getPlayerView(state, 0), acknowledged };
}

it('Présente le chelem annoncé dans un avis à acquitter', () => {
    const { view, acknowledged } = announcedSlam();
    const notice = pending(view, acknowledged);
    expect(notice?.event).toEqual({ type: 'SlamDeclared', player: 0 });
    const alert = renderTable(view, notice).querySelector('.notice');
    expect(alert?.querySelector('p')?.textContent).toBe('Chelem annoncé par vous');
    expect(alert?.querySelector('button')?.textContent).toBe('Continuer');
});

it('Garde le chelem annoncé dans la barre après acquittement', () => {
    const { view } = announcedSlam();
    const table = renderTable(view, pending(view, view.journal.length));
    expect(table.querySelector('.notice')).toBeNull();
    expect(table.querySelector('.contract')?.textContent).toContain('Chelem annoncé');
});

it('Explique pourquoi l’Excuse est refusée après un chelem annoncé', async () => {
    const { view } = announcedSlam();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const submit = vi.fn();
    const noop = () => {};
    try {
        await renderAct(async () => {
            root.render(<Table view={view} notice={undefined} discard={[]} instant
                selectDiscard={noop} submit={submit} continueNotice={noop} menu={noop} scores={noop}/>);
        });
        const excuse = host.querySelector<HTMLButtonElement>('.hand-card[aria-label="Excuse"]')!;
        expect(excuse?.dataset.jouable).toBe('non');
        await renderAct(async () => { excuse.click(); });
        expect(host.querySelector('.your-turn')?.textContent).toBe('Excuse réservée au dernier pli');
        expect(submit).not.toHaveBeenCalled();
    } finally {
        await renderAct(async () => { root.unmount(); });
        vi.unstubAllGlobals();
    }
});

it.each([3, 5] as const)('Un écart et les compteurs affichent les bonnes tailles à %i joueurs', players => {
    const { state } = start('compteurs', players, players);
    const { dogSize, handSize } = variant(players);
    const discard = humanView({
        ...start('compteurs', players, players),
        state: { ...state, taker: 0, turn: 0, phase: 'discard', hands: [[...state.hands[0]!, ...state.dog], ...state.hands.slice(1)] }
    });
    const table = renderTable(discard);
    expect(table.textContent).toContain(`Valider l’écart · 0/${dogSize}`);
    expect([...table.querySelectorAll('.opponent span')].map(count => count.textContent))
        .toEqual(Array<string>(players - 1).fill(`${handSize} cartes`));
    const playing = renderTable(humanView(example('premier-pli', players)!));
    expect(playing.querySelector('.contract')?.textContent).toContain(`Pli 1/${handSize}`);
    const labels = [...table.querySelectorAll('.opponent strong')].map(item => item.textContent);
    expect(new Set(['Vous', ...labels]).size).toBe(players);
});

it.each([3, 5] as const)('Un choix de poignées utilise les seuils légaux et les atouts écartés à %i joueurs', players => {
    const initial = start('poignées', 1, players);
    const { handSize, dogSize, handfulSizes: [, , triple] } = variant(players);
    const kings = deck.filter(isKing);
    const trumps = deck.filter(isTrump).slice(0, players === 3 ? 21 : triple);
    const plain = deck.slice(0, handSize + dogSize - kings.length - trumps.length);
    const discardedTrumps = trumps.slice(1, 1 + dogSize - plain.length);
    const session = act({
        ...initial,
        state: {
            ...initial.state, phase: 'discard', turn: 0, contract: 'garde', taker: 0,
            hands: [[...kings, ...trumps, ...plain], ...initial.state.hands.slice(1)]
        }
    }, { type: 'discard', player: 0, cards: [...plain, ...discardedTrumps] });
    const view = humanView(act(session, { type: 'slam', player: 0, announce: true }));
    const legal = view.legalActions.filter(action => action.type === 'handful');
    expect(discardedTrumps.length).toBeGreaterThan(0);
    const afterDiscard = humanView(session);
    const announcement = pending(afterDiscard, session.acknowledged);
    expect(announcement?.event.type).toBe('DiscardValidated');
    const notice = renderTable(afterDiscard, announcement).querySelector('.felt > .notice');
    expect(notice?.querySelector('p')?.textContent).toBe('Atouts écartés par Vous');
    expect(notice?.querySelectorAll('svg')).toHaveLength(discardedTrumps.length);
    expect(notice?.querySelector('button')?.textContent).toBe('Continuer');
    const strongest = legal.find(action => action.cards.length === triple);
    for (const card of discardedTrumps) expect(strongest?.cards).toContain(card);
    const buttons = [...renderTable(view).querySelectorAll('.player-controls button')];
    expect(buttons.map(button => button.textContent)).toEqual([
        'Poignée triple', 'Poignée double', 'Poignée simple', 'Jouer'
    ]);
    expect(view.legalActions.some(action => action.type === 'play')).toBe(true);
});

it.each([11, 14])('Permet de remplacer un atout de la proposition avec %i atouts en main', async trumpCount => {
    const { state: initial } = start('choix de poignée', 1);
    const trumps = deck.filter(isTrump).slice(0, trumpCount);
    const hand = [...trumps, ...deck.slice(0, 18 - trumpCount)];
    const state = { ...initial, phase: 'playing' as const, turn: 0 as const, hands: [hand, ...initial.hands.slice(1)] };
    const view = getPlayerView(state, 0);
    const proposals = view.legalActions.filter(action => action.type === 'handful' && action.cards.length === 10);
    expect(proposals).toHaveLength(trumpCount === 11 ? 11 : 1);

    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const submit = vi.fn();
    const noop = () => {};
    const button = (label: string) => [...host.querySelectorAll('button')]
        .find(item => (item.getAttribute('aria-label') ?? item.textContent) === label)!;
    const click = async (label: string) => renderAct(async () => { button(label).click(); });
    const selection = () => [...host.querySelectorAll('[data-testid=hand-card][aria-pressed=true]')]
        .map(card => card.getAttribute('aria-label')).sort();
    try {
        await renderAct(async () => {
            root.render(<Table view={view} notice={undefined} discard={[]} instant
                selectDiscard={noop} submit={submit} continueNotice={noop} menu={noop} scores={noop}/>);
        });
        await click('Poignée simple');
        expect(selection()).toEqual(trumps.slice(0, 10).map(cardLabel).sort());
        expect(button('Montrer · 10/10').disabled).toBe(false);
        await click('Annuler');
        expect(button('Jouer')).toBeDefined();
        expect(selection()).toEqual([]);
        expect(submit).not.toHaveBeenCalled();

        await click('Poignée simple');
        await click('Atout 1');
        expect(button('Montrer · 9/10').disabled).toBe(true);
        await click('Atout 11');
        expect(button('Montrer · 10/10').disabled).toBe(false);
        await click('Montrer · 10/10');
        const action = { type: 'handful', player: 0, cards: trumps.slice(1, 11) } as const;
        expect(submit).toHaveBeenCalledExactlyOnceWith(action);
        if (trumpCount === 14) expect(proposals).not.toContainEqual(action);
        expect(applyAction(state, action).ok).toBe(true);
    } finally {
        await renderAct(async () => { root.unmount(); });
        host.remove();
        vi.unstubAllGlobals();
    }
});

it.each([true, false])('T15 injecte les vibrations du tour et du refus selon la préférence (%s)', async vibrations => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const submit = vi.fn();
    const vibrate = vi.fn();
    const noop = () => {};
    try {
        await renderAct(async () => {
            root.render(<Table view={humanView(example('milieu')!)} notice={undefined} discard={[]} instant
                settings={{ ...defaultSettings, vibrations }} vibrate={vibrate} selectDiscard={noop} submit={submit}
                continueNotice={noop} menu={noop} scores={noop}/>);
        });
        expect(vibrate.mock.calls).toEqual(vibrations ? [[35]] : []);
        await renderAct(async () => { host.querySelector<HTMLButtonElement>('.hand-card[data-jouable=non]')!.click(); });
        expect(host.querySelector('[role=status]')?.textContent).toBe('Carte non autorisée');
        expect(vibrate.mock.calls).toEqual(vibrations ? [[35], [25]] : []);
        expect(submit).not.toHaveBeenCalled();
    } finally {
        await renderAct(async () => { root.unmount(); });
        host.remove();
        vi.unstubAllGlobals();
    }
});

it.each([false, true, undefined])('conditionne la vibration à l’activation du document (%s)', async hasBeenActive => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate, userActivation: hasBeenActive === undefined ? undefined : { hasBeenActive } });
    const root = createRoot(document.createElement('div'));
    const noop = () => {};
    try {
        await renderAct(async () => {
            root.render(<Table view={humanView(example('milieu')!)} notice={undefined} discard={[]} instant
                settings={{ ...defaultSettings, vibrations: true }} selectDiscard={noop} submit={noop}
                continueNotice={noop} menu={noop} scores={noop}/>);
        });
        expect(vibrate.mock.calls).toEqual(hasBeenActive === false ? [] : [[35]]);
    } finally {
        await renderAct(async () => { root.unmount(); });
        vi.unstubAllGlobals();
    }
});
