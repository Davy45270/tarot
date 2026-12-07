import { useEffect, useRef, useState } from 'react';
import { AiClient } from '../../ai/workers/client.js';
import { getPlayerView } from '../../engine/index.js';
import { isPlayerCount } from '../../engine/variants.js';
import { createStorage } from '../../persistence/db.js';
import { act, applyDecision, example, humanView, pending, start, type Session } from '../game/controller.js';
import { animationTiming, defaultSettings, isSpeed, type Settings } from '../game/settings.js';
import { SettingsScreen } from './Settings.js';
import { Table } from '../table/Table.js';
import { Home } from './Home.js';
import { Score } from './Score.js';

const query = new URLSearchParams(location.search);
const speedOverride = query.get('vitesse');
const exampleName = query.get('exemple');
const aiSalt = query.get('ia') ?? undefined;
const requestedPlayers = Number(query.get('joueurs'));
const players = isPlayerCount(requestedPlayers) ? requestedPlayers : 4;
const storage = createStorage();

export function App() {
    const [session, setSession] = useState(() => exampleName ? example(exampleName, players, aiSalt) : undefined);
    const latest = useRef(session);
    const writes = useRef(Promise.resolve());
    const saveGeneration = useRef(0);
    const controlsBlocked = useRef(false);
    const [saving, setSaving] = useState(false);

    const [screen, setScreen] = useState<'home' | 'table' | 'scores'>(session ? 'table' : 'home');
    const [loading, setLoading] = useState(true);
    const [settings, setSettings] = useState(defaultSettings);
    const [settingsOpen, openSettings] = useState(false);
    const [settingsFailed, setSettingsFailed] = useState(false);
    const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const timing = animationTiming(isSpeed(speedOverride) ? speedOverride : settings.vitesse, reducedMotion);
    const [saveStatus, setSaveStatus] = useState<'failed' | 'conflict'>();
    const [corrupt, setCorrupt] = useState(false);
    const demo = useRef(Boolean(session));
    const holdCompletedTrick = demo.current && exampleName === 'pli-complet';
    const view = session ? humanView(session) : undefined;
    const notice = view && session ? pending(view, session.acknowledged) : undefined;


    function blockControls(value: boolean) {
        controlsBlocked.current = value;
        setSaving(value);
    }

    function update(next: Session, { afterUpdate, queueSelection = false }: { afterUpdate?: () => void; queueSelection?: boolean } = {}) {
        if (controlsBlocked.current || next === latest.current) return;
        const publish = () => {
            latest.current = next;
            setSession(next);
            afterUpdate?.();
        };
        if (demo.current) {
            publish();
            return;
        }

        // Garder les clics successifs en mémoire pendant l’écriture de l’écart.
        if (queueSelection) latest.current = next;
        else blockControls(true);

        const queuedGeneration = saveGeneration.current;
        writes.current = writes.current.then(async () => {
            if (queuedGeneration !== saveGeneration.current) return;
            try {
                const saved = await storage.save(next);
                if (saved === 'conflict') {
                    // Les écritures en attente appartiennent à la session remplacée.
                    saveGeneration.current++;
                    blockControls(true);
                    const current = await storage.load();
                    latest.current = current.session;
                    setSession(current.session);
                    setCorrupt(Boolean(current.corrupt));
                    setSaveStatus('conflict');
                    openSettings(false);
                    setScreen(current.session ? 'table' : 'home');
                    return;
                }
                setSaveStatus(previousStatus => {
                    if (!saved) return 'failed';
                    return previousStatus === 'conflict' ? previousStatus : undefined;
                });
                if (!queueSelection || latest.current === next) publish();
            } finally {
                if (!queueSelection || queuedGeneration !== saveGeneration.current) blockControls(false);
            }
        });
    }

    useEffect(() => {
        if (!loading) return;
        let active = true;
        void Promise.all([demo.current ? Promise.resolve(undefined) : storage.load(), storage.loadSettings()]).then(([saved, preferences]) => {
            if (!active) return;
            if (saved) {
                latest.current = saved.session;
                setSession(saved.session);
                setCorrupt(Boolean(saved.corrupt));
            }
            setSettings(preferences);
            setLoading(false);
        });
        return () => { active = false; };
    }, [loading]);

    useEffect(() => {
        const media = window.matchMedia('(prefers-reduced-motion: reduce)');
        const updateMotion = () => setReducedMotion(media.matches);
        media.addEventListener('change', updateMotion);
        updateMotion();
        return () => media.removeEventListener('change', updateMotion);
    }, []);

    useEffect(() => {
        if (loading || saving || settingsOpen || !session || screen !== 'table') return;
        const event = notice?.event;
        let callback: (() => void) | undefined;
        let delay = 0;
        if (event?.type === 'TrickCompleted' || event?.type === 'RoundCancelled') {
            if (event.type === 'TrickCompleted' && holdCompletedTrick) return;
            const acknowledged = notice!.index + 1;
            callback = () => { if (latest.current === session) update({ ...session, acknowledged }); };
            delay = event.type === 'TrickCompleted' ? timing.trick : timing.cancel;
        } else if (!notice && view?.turn != null && view.turn !== 0) {
            const seat = view.turn;
            const client = new AiClient();
            let cancelAnimation: (() => void) | undefined;
            const cancel = () => {
                cancelAnimation?.();
                client.cancel();
            };
            const schedule = () => {
                cancel();
                if (document.visibilityState === 'hidden') return;
                let cancelled = false;
                const animation = new Promise<void>(resolve => {
                    const timer = window.setTimeout(resolve, timing.turn);
                    cancelAnimation = () => {
                        cancelled = true;
                        window.clearTimeout(timer);
                        resolve();
                    };
                });
                const position = {
                    view: getPlayerView(session.state, seat), level: session.level, memory: session.memories[seat]!
                };
                const decision = client.request(position, () => latest.current === session && document.visibilityState !== 'hidden');
                void Promise.all([animation, decision]).then(([, result]) => {
                    if (result && !cancelled && document.visibilityState !== 'hidden' && latest.current === session) {
                        update(applyDecision(session, result));
                    }
                }).catch(error => console.error(error));
            };
            document.addEventListener('visibilitychange', schedule);
            schedule();
            return () => {
                document.removeEventListener('visibilitychange', schedule);
                cancel();
            };
        }
        if (!callback) return;
        const timer = window.setTimeout(callback, delay);
        return () => window.clearTimeout(timer);
    });

    function changeSettings(next: Settings) {
        setSettings(next);
        void storage.saveSettings(next).then(saved => setSettingsFailed(!saved));
    }

    const settingsScreen = settingsOpen && <SettingsScreen settings={settings} change={changeSettings}
        back={() => openSettings(false)} fromTable={screen === 'table'} saveFailed={settingsFailed}/>;
    if (loading) return <main className="home" role="status">Chargement de la partie…</main>;
    if (screen === 'home' || !session || !view) return <><Home hidden={settingsOpen} openSettings={() => openSettings(true)}
        saving={saving} settings={settings} changeSettings={changeSettings} saveStatus={saveStatus} corrupt={corrupt} initialPlayers={players} initialSeed={query.get('seed') ?? undefined}
        resume={session ? () => setScreen('table') : undefined}
        start={(rounds, count, seed, level) => {
            if (controlsBlocked.current) return;
            demo.current = false;
            setCorrupt(false);
            setSaveStatus(undefined);
            const dealSeed = seed || crypto.getRandomValues(new Uint32Array(4)).join('-');
            update(start(dealSeed, rounds, count, level, aiSalt), { afterUpdate: () => setScreen('table') });
        }}/>{settingsScreen}</>;

    if (screen === 'scores' || notice?.event.type === 'RoundScored' || view.phase === 'completed' && !notice) {
        return <main><Score view={view} close={() => setScreen('table')} restart={() => setScreen('home')}
            saveStatus={saveStatus} saving={saving}
            finish={view.rounds === 'libre' && view.phase !== 'completed' ? () => {
                update(act(session, { type: 'finish', player: 0 }), { afterUpdate: () => setScreen('scores') });
            } : undefined}
            next={notice?.event.type === 'RoundScored' ? () => {
                update({ ...session, acknowledged: notice.index + 1 }, { afterUpdate: () => setScreen('table') });
            } : undefined}/></main>;
    }

    return <><Table hidden={settingsOpen} openSettings={() => openSettings(true)} settings={settings} view={view} saveStatus={saveStatus} saving={saving} notice={notice} discard={session.discardSelection} instant={timing.skipCollect || holdCompletedTrick} trickDelay={timing.trick}
        selectDiscard={select => {
            const current = latest.current;
            if (controlsBlocked.current || current?.state !== session.state) return;
            const discardSelection = select(current.discardSelection);
            if (discardSelection !== current.discardSelection) update({ ...current, discardSelection }, { queueSelection: true });
        }}
        submit={action => {
            const current = latest.current;
            if (controlsBlocked.current || current?.state !== session.state) return;
            if (action.type === 'discard' && current !== session) return;
            update(act(current, action));
        }}
        continueNotice={() => { if (notice) update({ ...session, acknowledged: notice.index + 1 }); }}
        menu={() => setScreen('home')} scores={() => setScreen('scores')}/>{settingsScreen}</>;
}
