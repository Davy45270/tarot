import { rankOf, suitOf, type Card } from '../../engine/cards.js';

const symbols = {
    pique: 'M12 2C10 6 2 9 2 15a5 5 0 0 0 9 3l-2 5h6l-2-5a5 5 0 0 0 9-3c0-6-8-9-10-13Z',
    cœur: 'M12 22 3 13C-4 5 7-1 12 6c5-7 16-1 9 7Z',
    trèfle: 'M12 2a5 5 0 0 1 4 8 5 5 0 1 1-3 8l2 5H9l2-5a5 5 0 1 1-3-8 5 5 0 0 1 4-8Z',
    carreau: 'm12 1 10 11-10 11L2 12Z',
    atout: 'm12 1 2.8 7.5L23 12l-8.2 3.5L12 23l-2.8-7.5L1 12l8.2-3.5Z',
    excuse: 'M12 1a11 11 0 1 0 11 11A8 8 0 0 1 12 1Z'
};
const suits = { pique: 'pique', coeur: 'cœur', trefle: 'trèfle', carreau: 'carreau', atout: 'atout', excuse: 'excuse' } as const;
const order = ['atout', 'coeur', 'pique', 'carreau', 'trefle', 'excuse'];
const honors = ['Valet', 'Cavalier', 'Dame', 'Roi'];

export function cardLabel(card: Card): string {
    const suit = suitOf(card);
    const rank = rankOf(card);
    if (suit === 'excuse') return 'Excuse';
    if (suit === 'atout') return `Atout ${rank}`;
    return `${honors[rank - 11] ?? (rank === 1 ? 'As' : rank)} de ${suits[suit]}`;
}

export function sortCards(cards: readonly Card[]): Card[] {
    return [...cards].sort((a, b) => order.indexOf(suitOf(a)) - order.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));
}

export function CardArt({ card }: { card?: Card }) {
    if (!card) return <svg viewBox="0 0 56 78" role="img" aria-label="Dos de carte">
        <rect width="56" height="78" rx="6" fill="#192c45"/>
        <rect x="4" y="4" width="48" height="70" rx="4" fill="none" stroke="#e8bd78"/>
        <rect x="9" y="9" width="38" height="60" rx="3" fill="none" stroke="#e8bd78"/>
        <path d="M17 33H39M14 39H42M17 45H39" fill="none" stroke="#e8bd78"/>
    </svg>;
    const suit = suitOf(card);
    const rank = rankOf(card);
    const ink = suit === 'coeur' || suit === 'carreau' ? '#a32336' : suit === 'atout' ? '#664303' : '#192c45';
    const inkClass = suit === 'coeur' || suit === 'carreau' ? 'card-ink card-ink-red' : 'card-ink';
    const value = suit === 'excuse' ? 'EX' : suit === 'atout' ? rank : honors[rank - 11]?.[0] ?? (rank === 1 ? 'A' : rank);
    return <svg viewBox="0 0 56 78" role="img" aria-label={cardLabel(card)}>
        <rect className="card-face" x=".5" y=".5" width="55" height="77" rx="5" fill="#fff9eb" stroke="#af9b74"/>
        <path d="M5 46H51M5 69H51M5 48V67M51 48V67" fill="none" stroke="#c6ae7e"/>
        <text className={inkClass} x="6" y="23" fill={ink} fontSize="18" fontFamily="sans-serif" fontWeight="bold">{value}</text>
        <path className={inkClass} d={symbols[suits[suit]]} transform="translate(6 28) scale(.58)" fill={ink}/>
        <path className={inkClass} d={symbols[suits[suit]]} transform="translate(27 49) scale(.73)" fill={ink}/>
    </svg>;
}

export function CardSpread({ cards }: { cards: readonly Card[] }) {
    return <div className="spread">{cards.map(card => <CardArt key={card} card={card}/>)}</div>;
}
