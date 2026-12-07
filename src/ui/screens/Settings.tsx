import { isSpeed, speeds, type Settings } from '../game/settings.js';

interface FieldsProps {
    settings: Readonly<Settings>;
    change: (settings: Settings) => void;
}

export function SpeedField({ settings, change }: FieldsProps) {
    return <label>Vitesse des animations
        <select value={settings.vitesse} onChange={event => {
            const vitesse = event.target.value;
            if (isSpeed(vitesse)) change({ ...settings, vitesse });
        }}>
            {Object.entries(speeds).map(([id, speed]) => <option key={id} value={id}>{speed.label}</option>)}
        </select>
    </label>;
}

export function TableFields({ settings, change }: FieldsProps) {
    return <>
        <label className="settings-check"><input type="checkbox" checked={settings.surbrillance}
            onChange={event => change({ ...settings, surbrillance: event.target.checked })}/>
            Surbrillance des cartes légales
        </label>
        <label className="settings-check"><input type="checkbox" checked={settings.compteur}
            onChange={event => change({ ...settings, compteur: event.target.checked })}/>
            Compteur d’atouts
        </label>
    </>;
}

function Preference({ field, label, settings, change }: FieldsProps & {
    field: 'uneLigne' | 'gaucher' | 'grandesCartes' | 'contraste' | 'vibrations';
    label: string;
}) {
    return <label className="settings-check"><input type="checkbox" checked={settings[field]}
        onChange={event => change({ ...settings, [field]: event.target.checked })}/>
        {label}
    </label>;
}

export function SettingsScreen({ settings, change, back, fromTable, saveFailed }: FieldsProps & {
    back: () => void;
    fromTable: boolean;
    saveFailed: boolean;
}) {
    return <main className="sheet settings-sheet">
        <h1>Paramètres</h1>
        <div className="settings-controls">
            <div className="settings-column">
                <fieldset>
                    <legend>Partie</legend>
                    <SpeedField settings={settings} change={change}/>
                    <TableFields settings={settings} change={change}/>
                </fieldset>
                <fieldset>
                    <legend>Jeu des cartes</legend>
                    <label className="settings-check"><input type="radio" name="mode" value="confirmer"
                        checked={settings.mode === 'confirmer'} onChange={() => change({ ...settings, mode: 'confirmer' })}/>
                        Toucher puis confirmer
                    </label>
                    <label className="settings-check"><input type="radio" name="mode" value="direct"
                        checked={settings.mode === 'direct'} onChange={() => change({ ...settings, mode: 'direct' })}/>
                        Jeu direct
                    </label>
                    <Preference field="uneLigne" label="Main sur une ligne" settings={settings} change={change}/>
                </fieldset>
            </div>
            <fieldset>
                <legend>Confort</legend>
                <Preference field="gaucher" label="Mode gaucher" settings={settings} change={change}/>
                <Preference field="grandesCartes" label="Grandes cartes" settings={settings} change={change}/>
                <Preference field="contraste" label="Contraste élevé" settings={settings} change={change}/>
                <Preference field="vibrations" label="Vibrations" settings={settings} change={change}/>
            </fieldset>
        </div>
        <footer className="settings-actions">
            {saveFailed && <p role="status">Les paramètres n’ont pas pu être enregistrés.</p>}
            <button className="primary" onClick={back}>{fromTable ? 'Retour à la table' : 'Retour à l’accueil'}</button>
        </footer>
    </main>;
}
