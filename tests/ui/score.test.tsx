import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { contractScore } from '../../src/engine/scoring.js';
import { example, humanView } from '../../src/ui/game/controller.js';
import { Score } from '../../src/ui/screens/Score.js';

it.each([
    [81, '40,5 points pour 41 requis · chutée de 0,5 (compté 1)'],
    [83, '41,5 points pour 41 requis · faite de 0,5 (compté 1)'],
    [84, '42 points pour 41 requis · faite de 1'],
    [82, '41 points pour 41 requis · faite de 0'],
] as const)('explicite le résultat du contrat avec %i demi-points', (takerHalfPoints, summary) => {
    const view = humanView(example('score')!);
    const bouts = 2;
    const journal = view.journal.map(event => event.type === 'RoundScored'
        ? { ...event, score: { ...event.score, bouts, takerHalfPoints, ...contractScore(takerHalfPoints, bouts, event.score.contract) } }
        : event);
    const noop = () => {};
    expect(renderToStaticMarkup(<Score view={{ ...view, journal }} close={noop} restart={noop}/>)).toContain(`${summary}</p>`);
});

it.each([3, 5] as const)('Un score et un classement affichent une colonne par joueur à %i', players => {
    const view = humanView(example('score', players)!);
    const noop = () => {};
    const render = (partner: 1 | null) => {
        const journal = view.journal.map(event => event.type === 'RoundScored'
            ? { ...event, score: { ...event.score, taker: 0 as const, partner } }
            : event);
        return renderToStaticMarkup(<Score view={{ ...view, journal }} close={noop} restart={noop}/>);
    };
    const tables = render(1).match(/<table[\s\S]*?<\/table>/g);
    expect(tables).toHaveLength(2);
    for (const table of tables!) expect(table.match(/<th scope="col">/g)).toHaveLength(players);
    if (players === 5) {
        expect(render(1)).toContain('avec Est');
        expect(render(null)).toContain('· seul');
    }
});

it('Classe les résultats finaux du plus grand score au plus petit', () => {
    const view = { ...humanView(example('score', 5)!), scores: [10, -12, 4, 20, -22] };
    const noop = () => {};
    const html = renderToStaticMarkup(<Score view={view} close={noop} restart={noop}/>);
    const ranking = html.match(/<table aria-label="Classement final"[\s\S]*?<\/table>/)?.[0];
    expect(ranking?.match(/<th scope="col">[^<]+<\/th>/g)).toEqual(
        ['Nord-Ouest', 'Vous', 'Nord-Est', 'Est', 'Ouest'].map(name => `<th scope="col">${name}</th>`));
});

it('Affiche le cumul de deux donnes distinctement du gain de la dernière', () => {
    const view = humanView(example('score', 5)!);
    const round = view.journal.find(event => event.type === 'RoundScored')!;
    const journal = [
        { ...round, score: { ...round.score, scores: [20, -5, -5, -5, -5] } },
        { ...round, score: { ...round.score, scores: [-8, 2, 2, 2, 2] } }
    ];
    const noop = () => {};
    const html = renderToStaticMarkup(<Score view={{ ...view, journal }} close={noop} restart={noop}/>);
    const second = html.match(/<table[^>]+aria-label="Gains et cumuls de la donne 2"[\s\S]*?<\/table>/)?.[0];
    expect(second).toContain('<tbody><tr><td>Gain −4</td>');
    expect(second).toContain('</tr><tr><td>Cumul +6</td>');
});

it('Conserve l’alerte de sauvegarde sur les résultats finaux', () => {
    const view = humanView(example('score')!);
    const noop = () => {};
    const html = renderToStaticMarkup(<Score view={view} saveStatus="failed" close={noop} restart={noop}/>);
    expect(html).toContain('Partie terminée');
    expect(html).toContain('role="status">Sauvegarde impossible');
});

it('Affiche les valeurs signées du Petit au bout, de la poignée et du chelem', () => {
    const view = humanView(example('score')!);
    const journal = view.journal.map(event => event.type === 'RoundScored'
        ? { ...event, score: { ...event.score, petitAuBout: 40, handful: 60, slam: -400 } }
        : event);
    const noop = () => {};
    const html = renderToStaticMarkup(<Score view={{ ...view, journal }} close={noop} restart={noop}/>);
    expect(html).toContain('<dt>Petit au bout</dt><dd>+20</dd>');
    expect(html).toContain('<dt>Poignée</dt><dd>+30</dd>');
    expect(html).toContain('<dt>Chelem</dt><dd>−200</dd>');
});
