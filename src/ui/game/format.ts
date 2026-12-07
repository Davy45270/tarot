import type { Bid } from '../../engine/bidding.js';
import type { PlayerCount } from '../../engine/variants.js';

export const seating = {
    3: [['Vous', 'south'], ['Est', 'east'], ['Ouest', 'west']],
    4: [['Vous', 'south'], ['Est', 'east'], ['Nord', 'north'], ['Ouest', 'west']],
    5: [['Vous', 'south'], ['Est', 'east'], ['Nord-Est', 'northeast'], ['Nord-Ouest', 'northwest'], ['Ouest', 'west']]
} as const satisfies Record<PlayerCount, readonly (readonly [string, string])[]>;
export const bids: Record<Bid, string> = {
    pass: 'Passe', petite: 'Petite', garde: 'Garde', 'garde-sans': 'Garde sans', 'garde-contre': 'Garde contre'
};

const decimal = new Intl.NumberFormat('fr-FR');
export function points(halfPoints: number, signed = false): string {
    const sign = halfPoints < 0 ? '−' : signed && halfPoints > 0 ? '+' : '';
    return sign + decimal.format(Math.abs(halfPoints) / 2);
}
