import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Card } from '../../engine/index.js';
import { CardArt, cardLabel, sortCards } from '../cards/cards.js';

interface Props {
    cards: readonly Card[];
    choosing: boolean;
    enabled: readonly Card[];
    selected: readonly Card[];
    highlight?: boolean;
    oneLine?: boolean;
    choose: (card: Card) => void;
    play?: (card: Card) => void;
}

function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
    const direction = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    const buttons = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('.hand-card'));
    const index = buttons.indexOf(event.currentTarget);
    buttons[(index + direction + buttons.length) % buttons.length]?.focus();
}

interface Press {
    id: number;
    card: Card;
    button: HTMLButtonElement;
    x: number;
    y: number;
    timer: number;
    moved: boolean;
    enlarged: boolean;
}

function movesUp(dx: number, dy: number) {
    return -dy > Math.abs(dx);
}

export function Hand({ cards, choosing, enabled, selected, choose, play, highlight = true, oneLine = false }: Props) {
    const press = useRef<Press>(null);
    const suppressClick = useRef(false);
    const [preview, showPreview] = useState<{ card: Card; width: number; keyboard: boolean }>();

    const finish = (id: number) => {
        const active = press.current;
        if (!active || active.id !== id) return;
        press.current = null;
        window.clearTimeout(active.timer);
        active.button.style.removeProperty('--drag-y');
        active.button.style.removeProperty('--drag-top');
        active.button.style.removeProperty('--drag-left');
        if (active.enlarged) showPreview(undefined);
        return active;
    };

    useEffect(() => () => window.clearTimeout(press.current?.timer), []);
    useEffect(() => {
        if (!preview) return;
        const close = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape' || event.type === 'keyup' && preview.keyboard && event.key === 'Enter') {
                event.preventDefault();
                showPreview(undefined);
            }
        };
        window.addEventListener('keydown', close);
        window.addEventListener('keyup', close);
        return () => {
            window.removeEventListener('keydown', close);
            window.removeEventListener('keyup', close);
        };
    }, [preview]);

    const begin = (event: PointerEvent<HTMLButtonElement>, card: Card) => {
        if (!event.isPrimary || event.button !== 0 || press.current) return;
        suppressClick.current = false;
        const button = event.currentTarget;
        button.setPointerCapture(event.pointerId);
        if (oneLine) {
            const { top, left } = button.getBoundingClientRect();
            button.style.setProperty('--drag-top', `${top}px`);
            button.style.setProperty('--drag-left', `${left}px`);
        }
        const active: Press = {
            id: event.pointerId, card, button, x: event.clientX, y: event.clientY,
            moved: false, enlarged: false,
            timer: window.setTimeout(() => {
                active.enlarged = true;
                suppressClick.current = true;
                showPreview({ card, width: button.getBoundingClientRect().width * 2, keyboard: false });
            }, 450)
        };
        press.current = active;
    };

    const move = (event: PointerEvent<HTMLButtonElement>) => {
        const active = press.current;
        if (!active || active.id !== event.pointerId || active.enlarged) return;
        const dx = event.clientX - active.x;
        const dy = event.clientY - active.y;
        if (Math.hypot(dx, dy) <= 10 && !active.moved) return;
        active.moved = true;
        suppressClick.current = true;
        window.clearTimeout(active.timer);
        if (play && movesUp(dx, dy)) {
            active.button.style.setProperty('--drag-y', `${dy}px`);
        } else active.button.style.removeProperty('--drag-y');
    };

    const release = (event: PointerEvent<HTMLButtonElement>) => {
        const active = finish(event.pointerId);
        if (!active || active.enlarged) return;
        const dx = event.clientX - active.x;
        const dy = event.clientY - active.y;
        const moved = Math.hypot(dx, dy) > 10;
        if (moved) suppressClick.current = true;
        if (!play || !moved && !active.moved || !movesUp(dx, dy)) return;
        const hand = active.button.closest('.hand')!;
        if (event.clientY <= hand.getBoundingClientRect().top - active.button.getBoundingClientRect().height / 3) {
            play(active.card);
        }
    };

    return <>
        <div className={`hand${choosing ? ' hand-choosing' : ''}${cards.length > 18 ? ' hand-large' : ''}${highlight ? '' : ' hand-plain'}`} aria-label="Votre main" role="group"
            style={{ '--columns': Math.max(1, cards.length), '--rows': Math.ceil(cards.length / 6) } as CSSProperties}>
            {sortCards(cards).map(card => {
                const playable = choosing && enabled.includes(card);
                const clickable = playable || choosing && !highlight;
                return <button key={card} className="hand-card" data-testid="hand-card"
                    data-jouable={playable ? 'oui' : 'non'}
                    aria-label={cardLabel(card)} aria-pressed={selected.includes(card)}
                    aria-disabled={!clickable}
                    onPointerDown={event => begin(event, card)} onPointerMove={move} onPointerUp={release}
                    onPointerCancel={event => finish(event.pointerId)} onLostPointerCapture={event => finish(event.pointerId)}
                    onContextMenu={event => event.preventDefault()}
                    onKeyDown={event => {
                        if (event.shiftKey && event.key === 'Enter') {
                            event.preventDefault();
                            showPreview({ card, width: event.currentTarget.getBoundingClientRect().width * 2, keyboard: true });
                        } else moveFocus(event);
                    }}
                    onBlur={() => { if (preview?.keyboard) showPreview(undefined); }}
                    onClick={event => {
                        if (choosing && !(event.detail && suppressClick.current)) choose(card);
                    }}>
                    <CardArt card={card}/>
                </button>;
            })}
        </div>
        {preview && <div className="card-preview" role="dialog" aria-label={cardLabel(preview.card)}>
            <div style={{ width: preview.width }}><CardArt card={preview.card}/></div>
        </div>}
    </>;
}
