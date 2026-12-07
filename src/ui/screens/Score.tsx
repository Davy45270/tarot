import type { PlayerCount, PlayerView } from '../../engine/index.js';
import { variant } from '../../engine/variants.js';
import { SaveStatus, type SaveStatusKind } from '../game/SaveStatus.js';
import { bids, points, seating } from '../game/format.js';

interface Props {
    saving?: boolean;
    view: PlayerView<PlayerCount>;
    finish?: () => void;
    saveStatus?: SaveStatusKind;
    close: () => void;
    next?: () => void;
    restart: () => void;
}

export function Score({ saving, view, close, next, restart, finish, saveStatus }: Props) {
    const { seats } = variant(view.players);
    const names = seating[view.players].map(([name]) => name);
    const scores = view.journal.flatMap(event => event.type === 'RoundScored' ? [event.score] : []);
    const ranking = [...seats].sort((a, b) => view.scores[b]! - view.scores[a]!);
    const cumulative = seats.map(() => 0);
    return <section className="sheet score-sheet" data-players={view.players} aria-label="Feuille de score">
        <header>
            <h1>{view.phase === 'completed' ? 'Partie terminée' : 'Scores'}</h1>
            {saveStatus && <SaveStatus kind={saveStatus}/>}
        </header>
        <div className="score-results" role="region" aria-label="Résultats" tabIndex={0}>
            {view.phase === 'completed' && (view.players === 4
                ? <ol className="score-ranking">{ranking.map(seat => <li key={seat}>{names[seat]} · {points(view.scores[seat]!, true)}</li>)}</ol>
                : <table aria-label="Classement final" className="score-ranking score-columns">
                    <thead><tr>{ranking.map(seat => <th key={seat} scope="col">{names[seat]}</th>)}</tr></thead>
                    <tbody><tr>{ranking.map(seat => <td key={seat}>{points(view.scores[seat]!, true)}</td>)}</tr></tbody>
                </table>)}
            <div className="score-rounds">
                {scores.length === 0 && <p>Aucune donne terminée.</p>}
                {scores.map((score, index) => {
                    seats.forEach(seat => { cumulative[seat] = cumulative[seat]! + score.scores[seat]!; });
                    const margin = Math.abs(score.takerHalfPoints - score.target);
                    return <article key={index}>
                        <h2>Donne {index + 1} · {bids[score.contract]} · {names[score.taker]}
                            {view.players === 5 && (score.partner === null ? ' · seul' : ` avec ${names[score.partner]}`)}</h2>
                        <p>{score.bouts} bouts · {points(score.takerHalfPoints)} points pour {points(score.target)} requis
                            {' · '}{score.won ? 'faite' : 'chutée'} de {points(margin)}
                            {margin !== score.margin && ` (compté ${points(score.margin)})`}</p>
                        <dl><div><dt>Petit au bout</dt><dd>{points(score.petitAuBout, true)}</dd></div>
                            <div><dt>Poignée</dt><dd>{points(score.handful, true)}</dd></div>
                            <div><dt>Chelem</dt><dd>{points(score.slam, true)}</dd></div></dl>
                        {view.players === 4 ? <table>
                            <thead><tr><th>Joueur</th><th>Gain</th><th>Cumul</th></tr></thead>
                            <tbody>{seats.map(seat => <tr key={seat}><th scope="row">{names[seat]}</th>
                                <td>{points(score.scores[seat]!, true)}</td><td>{points(cumulative[seat]!, true)}</td></tr>)}</tbody>
                        </table> : <table className="score-columns" aria-label={`Gains et cumuls de la donne ${index + 1}`}>
                            <thead><tr>{seats.map(seat => <th key={seat} scope="col">{names[seat]}</th>)}</tr></thead>
                            <tbody>
                                <tr>{seats.map(seat => <td key={seat}>Gain {points(score.scores[seat]!, true)}</td>)}</tr>
                                <tr>{seats.map(seat => <td key={seat}>Cumul {points(cumulative[seat]!, true)}</td>)}</tr>
                            </tbody>
                        </table>}
                    </article>;
                })}
            </div>
        </div>
        <footer className="score-actions">
            {view.phase === 'completed' ? <button className="primary" onClick={restart}>Nouvelle partie</button>
                : next ? <button className="primary" disabled={saving} onClick={next}>Donne suivante</button>
                : <button onClick={close}>Retour à la table</button>}
            {finish && <button disabled={saving} onClick={finish}>Terminer la partie</button>}
        </footer>
    </section>;
}
