import { discardAt, discardOptions, isLegalDiscard, legalDiscards } from '../src/engine/discard.js';
import { expect, it } from 'vitest';
import { chooseAmateur, chooseBeginner, discard } from '../src/ai/heuristic.js';
import { readKnowledge } from '../src/ai/knowledge.js';
import { deck, halfPoints, isBout, isKing, isTrump, rankOf, suits, suitOf, type Card } from '../src/engine/cards.js';
import { seedToState, shuffle } from '../src/engine/rng.js';
import { variant } from '../src/engine/variants.js';
import { applyAction, createGame, getPlayerView, type GameState } from '../src/engine/index.js';

function position(hand: Card[], options: Partial<GameState> = {}) {
    const initial = createGame({ players: 4, seed: 'heuristique' });
    return getPlayerView({ ...initial, turn: 0, hands: [hand, ...initial.hands.slice(1)], ...options }, 0);
}

it('enchérit sur une main forte et passe sur une main faible ou une enchère trop haute', () => {
    const strong = deck.filter(card => isTrump(card) && card !== 'atout:1').slice(-14).concat('excuse', 'pique:14', 'coeur:14', 'trefle:13');
    const weak = deck.filter(card => !isTrump(card) && !isBout(card) && !isKing(card) && !card.endsWith(':13')).slice(0, 18);
    for (const choose of [chooseAmateur, chooseBeginner]) {
        const [strongBid] = choose(position(strong));
        expect(strongBid.type === 'bid' && strongBid.bid).toMatch(/^garde/);
        expect(choose(position(weak))[0]).toMatchObject({ type: 'bid', bid: 'pass' });
        expect(choose(position(strong, { contract: 'garde-contre', taker: 3 }))[0])
            .toMatchObject({ type: 'bid', bid: 'pass' });
    }
});

it('écarte légalement, crée une coupe et couche une figure non protégée', () => {
    const hand: Card[] = [
        'pique:13', 'pique:2', 'coeur:14', 'coeur:13', 'coeur:1',
        'carreau:14', 'carreau:11', 'carreau:2', 'carreau:3', 'carreau:4',
        'trefle:14', 'trefle:8', 'trefle:9', 'trefle:10', 'trefle:11',
        'atout:1', 'atout:5', 'atout:9', 'atout:12', 'atout:15', 'atout:18', 'atout:20', 'atout:21', 'excuse'
    ];
    const view = position(hand, { phase: 'discard', taker: 0 });
    const [action] = chooseAmateur(view);
    if (action.type !== 'discard') throw new Error('Écart attendu');
    expect(isLegalDiscard(hand, action.cards)).toBe(true);
    expect(action.cards).toEqual(expect.arrayContaining(['pique:13', 'pique:2']));
    expect(action.cards.some(card => isKing(card) || isBout(card) || isTrump(card))).toBe(false);
    expect(action.cards).not.toContain('coeur:13');
});

it('protège le Petit et le sauve sur une coupe sûre', () => {
    const view = position(['atout:1', 'atout:6', 'atout:12'], {
        phase: 'playing', taker: 0, currentTrick: [{ player: 3, card: 'pique:14' }]
    });
    expect(chooseAmateur(view)[0]).not.toMatchObject({ card: 'atout:1' });
    const lastToPlay = position(view.hand, {
        phase: 'playing', taker: 0, currentTrick: [
            { player: 1, card: 'pique:14' }, { player: 2, card: 'pique:2' }, { player: 3, card: 'pique:3' }
        ]
    });
    expect(chooseAmateur(lastToPlay)[0]).toMatchObject({ card: 'atout:1' });
});

it('chasse le Petit du preneur et entame une carte maîtresse en dehors de la chasse', () => {
    const defensive = position(['atout:6', 'atout:11', 'atout:12', 'atout:16', 'atout:20', 'pique:5'], {
        phase: 'playing', taker: 1
    });
    const [attack] = chooseAmateur(defensive);
    expect(attack.type === 'play' && attack.card).toMatch(/^atout:/);
    const master = position(['carreau:13', 'carreau:1', 'pique:2'], { phase: 'playing', taker: 0 });
    master.journal.push({ type: 'CardPlayed', player: 1, card: 'carreau:14' });
    expect(readKnowledge(master).masters.has('carreau:13')).toBe(true);
    expect(chooseAmateur(master)[0]).toMatchObject({ card: 'carreau:13' });
});

it('relit les coupes, les bouts joués, le chien, les atouts écartés et les poignées', () => {
    const view = position(['atout:8', 'coeur:8'], { phase: 'playing', taker: 1 });
    view.journal.push(
        { type: 'DogRevealed', cards: ['atout:21', 'atout:4'] },
        { type: 'DiscardValidated', player: 1, trumps: ['atout:4'] },
        { type: 'HandfulDeclared', player: 2, size: 10, cards: ['atout:18'] },
        { type: 'CardPlayed', player: 1, card: 'coeur:14' },
        { type: 'CardPlayed', player: 2, card: 'atout:1' },
        { type: 'CardPlayed', player: 3, card: 'pique:2' }
    );
    const knowledge = readKnowledge(view);
    expect(knowledge.voids[2]).toEqual(new Set(['coeur']));
    expect(knowledge.voids[3]).toEqual(new Set(['coeur', 'atout']));
    expect(knowledge.fallenBouts).toEqual(['atout:1']);
    expect(knowledge.petitInPlay).toBe(false);
    expect(knowledge.remainingTrumps).toHaveLength(19);
    expect(knowledge.revealed.get('atout:18')).toBe(2);
    expect(knowledge.revealed.get('atout:21')).toBe(1);
});

it('déclare une poignée et refuse le chelem', () => {
    const hand = deck.filter(isTrump).slice(0, 10).concat(deck.slice(0, 8));
    for (const choose of [chooseBeginner, chooseAmateur]) {
        const view = position(hand, { phase: 'playing', taker: 0 });
        const [action] = choose(view);
        expect(action).toMatchObject({ type: 'handful' });
        expect(view.legalActions).toContainEqual(action);
        expect(choose(position(hand, { phase: 'slam', taker: 0 }))[0]).toMatchObject({ type: 'slam', announce: false });
    }
});

it('joue des actions légales jusqu’au score et préserve la vue et le PRNG reçus', () => {
    for (const choose of [chooseBeginner, chooseAmateur]) {
        let state = createGame({ players: 4, seed: 'légalité' });
        const memory = [1, 2, 3, 4] satisfies [number, number, number, number];
        let turns = 0;
        while (state.turn !== null) {
            if (++turns > 250) throw new Error('Donne bloquée');
            const view = getPlayerView(state, state.turn);
            const before = structuredClone(view);
            const [action] = choose(view, memory);
            expect(view).toEqual(before);
            expect(memory).toEqual([1, 2, 3, 4]);
            if (action.type === 'discard') expect(isLegalDiscard(view.hand, action.cards)).toBe(true);
            else expect(view.legalActions).toContainEqual(action);
            const result = applyAction(state, action);
            if (!result.ok) throw new Error(result.error);
            state = result.state;
        }
        expect(state.completed).toBe(1);
    }
});

it('joue l’Excuse sur un pli perdu avant le dernier pli', () => {
    const view = position(['excuse', 'pique:2', 'atout:5'], {
        phase: 'playing', taker: 3, currentTrick: [{ player: 3, card: 'pique:14' }]
    });
    expect(chooseAmateur(view)[0]).toMatchObject({ card: 'excuse' });
});

it('garde le Petit maître quand il reste une autre entame et le joue au bout', () => {
    const view = position(['atout:1', 'pique:14'], { phase: 'playing', taker: 0 });
    for (const card of deck.filter(card => isTrump(card) && card !== 'atout:1')) {
        view.journal.push({ type: 'CardPlayed', player: 2, card });
    }
    expect(chooseAmateur(view)[0]).toMatchObject({ card: 'pique:14' });
    for (let index = 0; index < 17; index++) {
        view.journal.push({ type: 'TrickCompleted', plays: [], winner: 0 });
    }
    const last = position(['atout:1'], { phase: 'playing', taker: 0 });
    expect(chooseAmateur({ ...last, journal: view.journal })[0]).toMatchObject({ card: 'atout:1' });
});

it('I02 Reconnaît le partenaire dès le premier pli de son point de vue et après révélation pour les autres', () => {
    const initial = createGame({ players: 5, seed: 'camps visibles' });
    const lead = [
        { player: 0, card: 'coeur:14' }, { player: 1, card: 'coeur:1' },
        { player: 2, card: 'coeur:2' }, { player: 3, card: 'coeur:3' }
    ] as const;
    const calledCard = 'pique:14';
    const journal: typeof initial.journal = [...initial.journal,
        { type: 'PartnerCardCalled', player: 0, card: calledCard }];
    const state: GameState<5> = { ...initial, phase: 'playing', turn: 4, taker: 0,
        partner: 4, calledCard, currentTrick: [...lead], journal,
        hands: [...initial.hands.slice(0, 4), [calledCard, 'pique:1']]
    };
    const hiddenPartner = getPlayerView(state, 4);
    expect(hiddenPartner.partner).toBeUndefined();
    expect(readKnowledge(hiddenPartner).relation(0)).toBe('ally');
    expect(chooseAmateur(hiddenPartner)[0]).toMatchObject({ card: calledCard });

    const ordinaryHand: Card[] = ['pique:13', 'pique:1'];
    const revealedPlay = { player: 4, card: calledCard } as const;
    const disclosed = getPlayerView({
        ...state, hands: [...state.hands.slice(0, 4), ordinaryHand],
        tricks: [{ plays: [revealedPlay], winner: 4 }],
        journal: [...journal, { type: 'CardPlayed', ...revealedPlay }]
    }, 4);
    expect(disclosed.partner).toBe(4);
    expect(chooseAmateur(disclosed)[0]).toMatchObject({ card: 'pique:13' });
    const { partner: _partner, ...withoutDisclosure } = disclosed;
    expect(readKnowledge(withoutDisclosure).relation(0)).toBe('ally');

    const partnerLead = lead.map(play =>
        play.player === 1 ? { ...play, card: 'coeur:14' as const }
            : play.player === 0 ? { ...play, card: 'coeur:1' as const } : play);
    const defending = getPlayerView({
        ...state, partner: 1, hands: [...state.hands.slice(0, 4), ordinaryHand], currentTrick: partnerLead
    }, 4);
    expect(readKnowledge(defending).relation(1)).toBe('unknown');
    expect(chooseAmateur(defending)[0]).toMatchObject({ card: 'pique:1' });
    const defendingRevealed = { ...defending, partner: 1 } as const;
    expect(readKnowledge(defendingRevealed).relation(1)).toBe('enemy');
    expect(readKnowledge(defendingRevealed).relation(2)).toBe('ally');
    expect(chooseAmateur(defendingRevealed)[0]).toMatchObject({ card: 'pique:1' });
});

it.each([3, 4, 5] as const)('Maximise exactement la valeur de l’écart à %i joueurs sur 72 mains', players => {
    const { handSize, dogSize } = variant(players);
    const initial = createGame({ players, seed: 'écart optimal' });
    const ordinary = (card: Card) => !isBout(card) && !isKing(card) && !isTrump(card);
    for (let index = 0; index < 72; index++) {
        const [cards] = shuffle(deck, seedToState(`écart optimal-${players}-${index}`));
        // Alterner les mains ordinaires et les mains dont l'écart impose des atouts.
        const plainCount = index % 2 ? Math.max(handSize + dogSize - 26, index % dogSize) : dogSize + index % (handSize - dogSize);
        const tailored = cards.filter(ordinary).slice(0, plainCount)
            .concat(cards.filter(card => !ordinary(card)).slice(0, handSize + dogSize - plainCount));
        const [hand] = shuffle(tailored, seedToState(`ordre-${index}`));
        expect(hand).toHaveLength(handSize + dogSize);
        const view = getPlayerView({ ...initial, phase: 'discard', turn: 0, taker: 0,
            hands: [hand, ...initial.hands.slice(1)] }, 0);
        const groups = suits.map(suit => hand.filter(card => suitOf(card) === suit));
        const queens = new Set(groups.filter(group => group.some(isKing)).flatMap(group => group.filter(card => rankOf(card) === 13)));
        const value = (removed: Card[]) => removed.reduce((sum, card) => sum + (isTrump(card)
            ? (-30 - rankOf(card)) * 20 : queens.has(card) ? -160 : halfPoints(card) * 40 - rankOf(card)), 0)
            + groups.reduce((sum, group) => sum + (group.length && group.every(card => removed.includes(card))
                ? (35 - group.length) * 20 : 0), 0);
        const chosen = discard(view).cards;
        expect(isLegalDiscard(hand, chosen, dogSize)).toBe(true);
        const exhaustive = legalDiscards(hand, dogSize);
        const maximum = exhaustive.reduce((best, candidate) => Math.max(best, value(candidate)), -Infinity);
        expect(value(chosen)).toBe(maximum);
        expect(chosen).toEqual(exhaustive.find(candidate => value(candidate) === maximum));

        const options = discardOptions(hand, dogSize);
        expect(options.count).toBe(exhaustive.length);
        for (const rank of [0, Math.floor(options.count / 2), options.count - 1]) {
            expect(discardAt(options, rank)).toEqual(exhaustive[rank]);
        }
    }
});
