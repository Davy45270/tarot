import { deck, isTrump, type Card } from './cards.js';
import { shuffle, type RngState } from './rng.js';
import { nextSeat, variant, type PlayerCount, type PlayerId } from './variants.js';

const dogAfterPacket = {
    3: [3, 6, 9, 12, 15, 17],
    4: [4, 8, 12, 16, 20, 23],
    5: [5, 10, 15]
} satisfies Record<PlayerCount, number[]>;

export function deal(rng: RngState, dealer: PlayerId, players: PlayerCount = 4) {
    const { handSize, packetSize, seats } = variant(players);
    const [cards, next] = shuffle(deck, rng);
    const hands = seats.map((): Card[] => []);
    const dog: Card[] = [];
    let player = nextSeat(dealer, players);
    let offset = 0;
    for (let packet = 1; packet <= handSize * players / packetSize; packet++) {
        hands[player]!.push(...cards.slice(offset, offset + packetSize));
        offset += packetSize;
        if (dogAfterPacket[players].includes(packet)) dog.push(cards[offset++]!);
        player = nextSeat(player, players);
    }
    return { rng: next, hands, dog };
}

/** Distribution conservée pour le rejeu des sauvegardes V0.3. */
export function dealV03(rng: RngState, dealer: PlayerId) {
    const { handSize, seats } = variant(4);
    const [cards, next] = shuffle(deck, rng);
    const hands = seats.map((): Card[] => []);
    let player = nextSeat(dealer);
    const end = handSize * seats.length;
    for (const card of cards.slice(0, end)) {
        hands[player]!.push(card);
        player = nextSeat(player);
    }
    return { rng: next, hands, dog: cards.slice(end) };
}

export function hasPetitSec(hand: readonly Card[]): boolean {
    const trumps = hand.filter(isTrump);
    return trumps.length === 1 && trumps[0] === 'atout:1' && !hand.includes('excuse');
}
