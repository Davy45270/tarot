import { useState } from 'react';
import type { PlayerCount, Rounds } from '../../engine/index.js';
import { availableAiLevels, defaultAiLevel, isAiLevel, type AiLevel } from '../../ai/levels.js';
import type { Settings } from '../game/settings.js';
import { SpeedField, TableFields } from './Settings.js';
import { CardArt } from '../cards/cards.js';
import { SaveStatus, type SaveStatusKind } from '../game/SaveStatus.js';
import { gameDurations } from '../game/durations.js';

interface Props {
    saving?: boolean;
    resume?: () => void;
    start: (rounds: Rounds, players: PlayerCount, seed: string, level: AiLevel) => void;
    initialPlayers: PlayerCount;
    initialSeed?: string;
    corrupt: boolean;
    settings: Readonly<Settings>;
    changeSettings: (settings: Settings) => void;
    openSettings: () => void;
    hidden: boolean;
    saveStatus?: SaveStatusKind;
}

export function Home({ saving, resume, start, corrupt, saveStatus, initialPlayers, initialSeed, settings, changeSettings, openSettings, hidden }: Props) {
    const [players, setPlayers] = useState(initialPlayers);
    const [duration, setDuration] = useState<Rounds>(gameDurations[initialPlayers].defaultRounds);
    const [seed, setSeed] = useState(initialSeed ?? '');
    const [rules, setRules] = useState(false);
    const [level, setLevel] = useState(defaultAiLevel);
    if (hidden) return null;
    if (rules) return <main className="sheet rules-sheet">
        <h1>Règles et à propos</h1>
        <div className="rules-copy" role="region" aria-label="Règles du jeu" tabIndex={0}>
            <p>À trois, quatre et cinq, on joue 24, 18 et 15 plis. À cinq, la carte appelée peut donner
                un partenaire au preneur. En Petite et en Garde, il prend le chien et écarte 3 cartes à cinq,
                6 à trois ou quatre. Rois et bouts sont protégés. On redistribue si tous passent ou sur Petit sec.</p>
            <p>Fournissez à la couleur. Si vous ne pouvez pas, coupez à l’atout. Montez à l’atout si possible.
                L’Excuse se joue à tout moment, sauf pour le camp qui annonce un chelem. Il la garde
                pour le dernier pli tant que le chelem reste possible. Le gagnant du pli entame le suivant.</p>
            <p>Le Petit, le 21 et l’Excuse sont les trois bouts. Selon le nombre de bouts, le preneur doit
                réaliser 56, 51, 41 ou 36 points. Le Petit au bout, les poignées et le chelem modifient le score.</p>
            <p>Code sous licence MIT. Cartes et icônes sous licence CC BY 4.0.</p>
        </div>
        <button onClick={() => setRules(false)}>Retour à l’accueil</button>
    </main>;
    return <main className="home">
        <header className="home-brand">
            <h1>OpenCade Tarot</h1>
            <div className="crest"><CardArt card="atout:21"/><CardArt/><CardArt card="coeur:14"/></div>
        </header>
        <div className="home-controls">
            <div className="player-count" role="group" aria-label="Nombre de joueurs">
                {([3, 4, 5] as const).map(count => <button key={count} aria-pressed={players === count}
                    onClick={() => {
                        if (count === players) return;
                        setPlayers(count);
                        setDuration(current => current === 'libre' ? current : gameDurations[count].defaultRounds);
                    }}>{count} joueurs</button>)}
            </div>
            {saveStatus && <SaveStatus kind={saveStatus}/>}
            {corrupt && <p role="status">La sauvegarde est illisible. Vous pouvez lancer une nouvelle partie.</p>}
            <label>Nombre de donnes <select value={duration}
                onChange={event => setDuration(event.target.value === 'libre' ? 'libre' : Number(event.target.value))}>
                {gameDurations[players].options.map(rounds => <option key={rounds} value={rounds}>{rounds}</option>)}
                <option value="libre">Durée libre</option>
            </select></label>
            <label>Difficulté <select value={level} onChange={event => {
                if (isAiLevel(event.target.value)) setLevel(event.target.value);
            }}>
                {availableAiLevels.map(level => <option key={level.id} value={level.id}>{level.label}</option>)}
            </select></label>
            <SpeedField settings={settings} change={changeSettings}/>
            <div className="home-settings-checks"><TableFields settings={settings} change={changeSettings}/></div>
            {initialSeed !== undefined && <label>Graine <input value={seed} onChange={event => setSeed(event.target.value)}/></label>}
            <button className="primary" disabled={saving} onClick={() => start(duration, players, seed, level)}>
                Nouvelle partie
            </button>
            {resume && <button className="resume" onClick={resume}>Reprendre la partie</button>}
            <div className="home-links">
                <button onClick={openSettings}>Paramètres</button>
                <button onClick={() => setRules(true)}>Règles et à propos</button>
            </div>
        </div>
    </main>;
}
