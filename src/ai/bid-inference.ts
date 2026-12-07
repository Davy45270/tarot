import { multipliers, type Contract } from '../engine/bidding.js';
import { nextUint32 } from '../engine/rng.js';
import type { PlayerView } from '../engine/view.js';
import type { PlayerCount } from '../engine/variants.js';
import { handValue } from './heuristic.js';
import { roundEvents } from './knowledge.js';
import { bidThresholds } from './policy.js';
import { createSampler } from './sampling.js';

const contracts = Object.keys(multipliers) as Contract[];

// Une enchère renseigne sur la force de la main distribuée. Une passe sur
// une garde ne donne aucune indication sous le seuil de garde sans.
export function createBidSampler(view: PlayerView<PlayerCount>) {
    const draw = createSampler(view);
    const thresholds = bidThresholds[view.players];
    let highest = -1;
    const evidence = roundEvents(view).flatMap(event => {
        if (event.type !== 'BidSubmitted') return [];
        const lower = event.bid === 'pass' ? -1 : contracts.indexOf(event.bid);
        const upper = (lower < 0 ? highest : lower) + 1;
        highest = Math.max(highest, lower);
        return event.player === view.player ? [] : [{
            player: event.player, min: thresholds[lower] ?? -Infinity, max: thresholds[upper] ?? Infinity
        }];
    });

    return (rng: Parameters<typeof draw>[0], stop?: () => boolean) => {
        const [sample, next] = draw(rng, stop);
        if (!sample) return [undefined, next, 0] as const;
        const dealt = sample.journal[1];
        if (dealt?.type !== 'CardsDealt') throw new Error('Distribution absente du tirage');
        let likelihood = 1;
        for (const { player, min, max } of evidence) {
            const value = handValue(dealt.hands[player]!);
            const distance = Math.max(0, min - value, value - max);
            // Chaque joueur peut s'écarter du modèle d'enchères, même fortement.
            likelihood *= 0.25 + 0.75 * Math.exp(-distance / 9);
        }
        // Le rejet applique une moitié du poids, la moyenne pondérée l'autre.
        const weight = Math.sqrt(likelihood);
        if (weight === 1) return [sample, next, weight] as const;
        const [ticket, after] = nextUint32(next);
        return [ticket / 0x100000000 < weight ? sample : undefined, after, weight] as const;
    };
}
