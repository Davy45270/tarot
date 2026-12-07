// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { deck, rankOf, suitOf } from '../../src/engine/cards.js';
import { CardArt, cardLabel } from '../../src/ui/cards/cards.js';

it('donne un libellé et un dessin SVG distincts à chacune des cartes', () => {
    expect(new Set(deck.map(cardLabel)).size).toBe(78);
    expect(cardLabel('coeur:14')).toBe('Roi de cœur');
    expect(cardLabel('atout:21')).toBe('Atout 21');
    expect(cardLabel('excuse')).toBe('Excuse');
    const colorIndices = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'V', 'C', 'D', 'R'];
    const faces = new Set<string>();
    for (const card of deck) {
        const host = document.createElement('div');
        host.innerHTML = renderToStaticMarkup(<CardArt card={card}/>);
        expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe(cardLabel(card));
        const index = host.querySelector('svg text')?.textContent;
        const symbol = host.querySelector('svg text + path')?.getAttribute('d');
        const suit = suitOf(card);
        const rank = rankOf(card);
        const expectedIndex = suit === 'excuse' ? 'EX' : suit === 'atout' ? String(rank) : colorIndices[rank - 1];
        expect(index, card).toBe(expectedIndex);
        expect(symbol, card).toBeTruthy();
        expect(host.querySelector('svg text + path + path')?.getAttribute('d'), card).toBe(symbol);
        const face = JSON.stringify([index, symbol]);
        expect(faces.has(face), card).toBe(false);
        faces.add(face);
    }
});
