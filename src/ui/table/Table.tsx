import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Action, Card, PlayerCount, PlayerView } from '../../engine/index.js';
import { isTrump } from '../../engine/cards.js';
import { isLegalHandful } from '../../engine/rules.js';
import { variant } from '../../engine/variants.js';
import { CardArt, cardLabel, CardSpread, sortCards } from '../cards/cards.js';
import { pending, roundEvents } from '../game/controller.js';
import { discardable, isLegalDiscard } from '../game/discard.js';
import { bids, points, seating } from '../game/format.js';
import { SaveStatus, type SaveStatusKind } from '../game/SaveStatus.js';
import { defaultSettings, type Settings } from '../game/settings.js';
import { countTrumps } from '../game/trumps.js';
import { Hand } from './Hand.js';

interface Props {
    saving?: boolean;
    view: PlayerView<PlayerCount>;
    saveStatus?: SaveStatusKind;
    notice: ReturnType<typeof pending>;
    discard: Card[];
    selectDiscard: (select: (cards: Card[]) => Card[]) => void;
    submit: (action: Action) => void;
    continueNotice: () => void;
    menu: () => void;
    scores: () => void;
    instant: boolean;
    trickDelay?: number;
    settings?: Readonly<Settings>;
    openSettings?: () => void;
    hidden?: boolean;
    vibrate?: (duration: number) => void;
}

const vibrateDevice = (duration: number) => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    navigator.vibrate?.(duration);
};

const handfulLabels = ['simple', 'double', 'triple'];

export function Table({ saving, view, notice, discard, selectDiscard, submit, continueNotice, menu, scores, instant, saveStatus, trickDelay = 760, settings = defaultSettings, openSettings, hidden, vibrate = vibrateDevice }: Props) {
    const { seats, dogSize, handSize, handfulSizes } = variant(view.players);
    const names = seating[view.players].map(([name]) => name);
    const positions = seating[view.players].map(([, position]) => position);
    const handfulLabel = (size: number) => handfulLabels[handfulSizes.findIndex(threshold => threshold === size)];
    const [menuOpen, setMenuOpen] = useState(false);
    const [refusal, setRefusal] = useState<{ hand: Card[]; message: string }>();
    const [selected, select] = useState<Card>();
    const [handfulSelection, selectHandful] = useState<{ hand: Card[]; proposal: Card[]; cards: Card[] }>();
    const event = notice?.event;
    const finishedTrick = event?.type === 'TrickCompleted' ? event : undefined;
    const journal = notice ? view.journal.slice(0, notice.index + 1) : view.journal;
    const round = notice
        ? journal.slice(journal.findLastIndex(item => item.type === 'RoundStarted'))
        : roundEvents(view);
    const contract = round.find(item => item.type === 'ContractSelected');
    const slamAnnounced = round.some(item => item.type === 'SlamDeclared');
    const called = round.find(item => item.type === 'PartnerCardCalled');
    const calledPlay = called && round.find(item => item.type === 'CardPlayed' && item.card === called.card);
    const afterTrick = notice?.event.type === 'TrickCompleted' ? view.journal[notice.index + 1] : undefined;
    const revealedPartner = called && calledPlay?.type === 'CardPlayed'
        ? calledPlay.player === called.player ? null : calledPlay.player
        : undefined;
    const partner = view.players === 5 && afterTrick?.type === 'RoundScored'
        ? afterTrick.score.partner : revealedPartner;
    const revealed = round.some(item => item.type === 'DogRevealed');
    const discarded = round.some(item => item.type === 'DiscardValidated');
    const plays = finishedTrick?.plays ?? view.currentTrick;
    const playable = view.legalActions.flatMap(action => action.type === 'play' ? [action.card] : []);
    const bidding = !event && view.phase === 'bidding' && view.turn === 0;
    const calls = event ? [] : view.legalActions.filter(action => action.type === 'call');
    const discarding = !event && view.phase === 'discard' && view.turn === 0;
    const playing = !event && view.phase === 'playing' && view.turn === 0;
    const humanTurn = !event && view.turn === 0;
    const wasHumanTurn = useRef(false);
    useEffect(() => {
        if (hidden) return;
        if (humanTurn && !wasHumanTurn.current && settings.vibrations) vibrate(35);
        wasHumanTurn.current = humanTurn;
    }, [hidden, humanTurn, settings.vibrations, vibrate]);

    const handfuls = view.legalActions.filter(action => action.type === 'handful');
    const showingHandful = playing && handfuls.length > 0 && handfulSelection?.hand === view.hand ? handfulSelection : undefined;
    // Les atouts écartés inclus dans la proposition du moteur restent obligatoires.
    const requiredTrumps = showingHandful?.proposal.filter(card => !view.hand.includes(card)) ?? [];
    const canShowHandful = showingHandful && showingHandful.cards.length === showingHandful.proposal.length
        && isLegalHandful(view.hand, showingHandful.cards, view.players, requiredTrumps);
    const enabled = showingHandful
        ? view.hand.filter(card => isTrump(card) || card === 'excuse' && showingHandful.proposal.includes(card))
        : discarding ? discardable(view.hand, dogSize).filter(card => discard.length < dogSize || discard.includes(card))
        : playing ? playable : [];
    const currentSelection = selected && enabled.includes(selected) ? selected : undefined;
    const playCard = (card: Card) => {
        select(undefined);
        submit({ type: 'play', player: 0, card });
    };
    const choose = (card: Card, dragged = false) => {
        if (!enabled.includes(card)) {
            // En jeu, seule la réservation pour le chelem peut rendre l’Excuse injouable.
            const reservedExcuse = card === 'excuse' && playing && !showingHandful && slamAnnounced;
            setRefusal({ hand: view.hand, message: reservedExcuse ? 'Excuse réservée au dernier pli' : 'Carte non autorisée' });
            if (settings.vibrations) vibrate(25);
            return;
        }
        setRefusal(undefined);
        if (showingHandful) {
            selectHandful((selection = showingHandful) => ({
                ...selection, cards: selection.cards.includes(card) ? selection.cards.filter(item => item !== card) : [...selection.cards, card]
            }));
        } else if (discarding) {
            selectDiscard(cards => cards.includes(card) ? cards.filter(item => item !== card)
                : cards.length < dogSize ? [...cards, card] : cards);
        } else if (dragged || settings.mode === 'direct' || currentSelection === card) playCard(card);
        else select(card);
    };
    const trickNumber = Math.min(handSize, round.filter(item => item.type === 'TrickCompleted').length + (finishedTrick ? 0 : 1));
    const showTrick = (!event && view.phase === 'playing') || round.some(item => item.type === 'CardPlayed');
    const roundNumber = journal.filter(item => item.type === 'RoundScored').length + 1;
    const roundLabel = view.rounds === 'libre' ? roundNumber : `${Math.min(view.rounds, roundNumber)}/${view.rounds}`;
    const visibleHand = event?.type === 'DogRevealed' && view.taker === 0
        ? view.hand.filter(card => !event.cards.includes(card))
        : event?.type === 'RoundCancelled' || finishedTrick && roundNumber <= view.completed ? [] : view.hand;

    if (hidden) return null;
    const trumps = settings.compteur ? countTrumps({ hand: visibleHand, journal }) : undefined;
    const refusalMessage = refusal?.hand === view.hand ? refusal.message : undefined;
    const layout = [
        settings.uneLigne && 'table-one-line',
        settings.gaucher && 'table-left-handed',
        settings.grandesCartes && 'table-large-cards',
        settings.contraste && 'table-high-contrast'
    ].filter(Boolean).join(' ');
    return <main className={`table ${layout} table-${view.players}${bidding ? ' table-bidding' : calls.length ? ' table-calling' : ''}`} data-testid="table"
        style={{ '--trick-delay': `${trickDelay}ms` } as CSSProperties}>
        <header className="table-header">
            <div className="table-bar">
                <div className="table-summary">
                    <div className="contract">{contract ? `${bids[contract.contract]} · ${names[contract.player]}` : 'Enchères'}
                        {partner === null && ' · Seul'}{partner === 0 && ' · Partenaire'}
                        {slamAnnounced && ' · Chelem annoncé'}
                        <small>Donne {roundLabel}{showTrick && ` · Pli ${trickNumber}/${handSize}`}</small>
                        {called && <small>Appel · {cardLabel(called.card)}</small>}
                    </div>
                    <ul className="table-scores" role="list" aria-label="Scores cumulés">
                        {seats.map(seat => <li key={seat}>{names[seat]} <strong>{points(view.scores[seat]!, true)}</strong></li>)}
                    </ul>
                </div>
                <button onClick={scores}>Scores</button>
                <button aria-expanded={openSettings ? menuOpen : undefined} onClick={() => {
                    if (openSettings) setMenuOpen(!menuOpen);
                    else menu();
                }}>Menu</button>
            </div>
            {trumps && (trumps.played.length ? <details className="trump-counter">
                <summary title="Atouts restants hors de votre main">
                    Atouts : {trumps.played.length} tombés · {trumps.remaining} hors de votre main
                </summary>
                <span className="played-trumps">{trumps.played.join(', ')}</span>
            </details> : <p className="trump-counter">Atouts : 0 tombés · {trumps.remaining} hors de votre main</p>)}
            {menuOpen && <div className="table-menu">
                <button onClick={() => { setMenuOpen(false); openSettings?.(); }}>Paramètres</button>
                <button onClick={menu}>Accueil</button>
            </div>}
            {saveStatus && <SaveStatus kind={saveStatus}/>}
        </header>
        <section className="felt" aria-label="Pli en cours">
            {seats.slice(1).map(seat => {
                const bid = round.find(item => item.type === 'BidSubmitted' && item.player === seat);
                const count = handSize - round.filter(item => item.type === 'CardPlayed' && item.player === seat).length
                    + (revealed && !discarded && contract?.player === seat ? dogSize : 0);
                return <div key={seat} data-siege={seat} className={`opponent ${positions[seat]}${!event && view.turn === seat ? ' active' : ''}`}>
                    <strong>{names[seat]}</strong> <span>{count} cartes</span>
                    {contract?.player === seat && <small>Preneur</small>}
                    {partner === seat && <small>Partenaire</small>}
                    {!event && view.turn === seat && <small>À jouer</small>}
                    {bid?.type === 'BidSubmitted' && (view.players === 4 || !contract) && <small className="bid-bubble">{bids[bid.bid]}</small>}
                </div>;
            })}
            <div className={`trick${finishedTrick && !instant ? ` collect-${positions[finishedTrick.winner]}` : ''}`}>
                {plays.map(({ player, card }) => <div key={player} className={positions[player]} data-joueur={player}><CardArt card={card}/><span className="trick-name">{names[player]}</span></div>)}
            </div>
            {finishedTrick && <p className="trick-result" role="status">Pli remporté par {names[finishedTrick.winner]}</p>}
            {event && !finishedTrick && <div className="notice" role="status">
                {event.type === 'RoundCancelled' && <p>{event.reason === 'petit-sec' ? 'Petit sec' : 'Tout le monde passe'} · Nouvelle distribution</p>}
                {event.type === 'PartnerCardCalled' && <p>{names[event.player]} appelle {cardLabel(event.card).startsWith('Dame') ? 'la' : 'le'} {cardLabel(event.card).toLowerCase()}</p>}
                {event.type === 'DogRevealed' && <><p>Chien révélé</p><CardSpread cards={event.cards}/></>}
                {event.type === 'DiscardValidated' && <><p>Atouts écartés par {names[event.player]}</p><CardSpread cards={event.trumps}/></>}
                {event.type === 'SlamDeclared' && <p>Chelem annoncé par {event.player === 0 ? 'vous' : names[event.player]}</p>}
                {event.type === 'HandfulDeclared' && <><p>Poignée {handfulLabel(event.size)} · {names[event.player]}</p><CardSpread cards={sortCards(event.cards)}/></>}
                {event.type !== 'RoundCancelled' && <button className="primary" disabled={saving} onClick={continueNotice}>Continuer</button>}
            </div>}
            {bidding && <div className="bidding-controls">
                {view.legalActions.map(action => action.type === 'bid'
                    && <button key={action.bid} disabled={saving} onClick={() => submit(action)}>{bids[action.bid]}</button>)}
            </div>}
            {calls.length > 0 && <div className="call-controls">
                <p>Quelle carte appelez-vous ?</p>
                <div>{calls.map(action => <button key={action.card} aria-label={cardLabel(action.card)} disabled={saving} onClick={() => submit(action)}>
                    <CardArt card={action.card}/><span>{cardLabel(action.card)}</span>
                </button>)}</div>
            </div>}
        </section>
        {!bidding && calls.length === 0 && <div className="player-controls">
            {!event && view.turn === 0 && <>
                {discarding && <button className="primary" disabled={saving || !isLegalDiscard(view.hand, discard, dogSize)}
                    onClick={() => submit({ type: 'discard', player: 0, cards: discard })}>Valider l’écart · {discard.length}/{dogSize}</button>}
                {view.phase === 'slam' && <>
                    <span>Annoncer un chelem ?</span>
                    {[false, true].map(announce => <button key={String(announce)} className={announce ? '' : 'primary'}
                        disabled={saving} onClick={() => submit({ type: 'slam', player: 0, announce })}>{announce ? 'Oui' : 'Non'}</button>)}
                </>}
                {view.phase === 'playing' && (showingHandful ? <>
                    <button className="primary" disabled={saving || !canShowHandful} onClick={() => {
                        if (!canShowHandful) return;
                        selectHandful(undefined);
                        select(undefined);
                        submit({ type: 'handful', player: 0, cards: showingHandful.cards });
                    }}>Montrer · {showingHandful.cards.length}/{showingHandful.proposal.length}</button>
                    <button disabled={saving} onClick={() => selectHandful(undefined)}>Annuler</button>
                </> : <>
                    {[...handfulSizes].reverse().map(size => {
                        const action = handfuls.find(candidate => candidate.cards.length === size);
                        return action && <button key={size} disabled={saving} onClick={() => selectHandful({ hand: view.hand, proposal: action.cards, cards: action.cards })}>Poignée {handfulLabel(size)}</button>;
                    })}
                    {settings.mode === 'confirmer' && <button className="primary" disabled={saving || !currentSelection}
                        onClick={() => { if (currentSelection) playCard(currentSelection); }}>Jouer</button>}
                </>)}
            </>}
            {(playing || discarding) && <span className="your-turn" role="status">
                {refusalMessage ?? (playing ? 'À vous' : '')}
            </span>}
            {!event && view.turn !== 0 && <span>Tour de {view.turn === null ? 'table' : names[view.turn]}</span>}
        </div>}
        <Hand oneLine={settings.uneLigne} highlight={settings.surbrillance} cards={visibleHand} choosing={!saving && (discarding || playing)} enabled={enabled} selected={showingHandful?.cards ?? (discarding ? discard : currentSelection ? [currentSelection] : [])} choose={choose} play={!saving && playing && !showingHandful ? card => choose(card, true) : undefined}/>
    </main>;
}
