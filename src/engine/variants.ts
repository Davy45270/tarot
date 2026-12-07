export type PlayerCount = 3 | 4 | 5;
export type PlayerId = 0 | 1 | 2 | 3 | 4;

const variants = {
    3: { seats: [0, 1, 2], handSize: 24, dogSize: 6, handfulSizes: [13, 15, 18], packetSize: 4 },
    4: { seats: [0, 1, 2, 3], handSize: 18, dogSize: 6, handfulSizes: [10, 13, 15], packetSize: 3 },
    5: { seats: [0, 1, 2, 3, 4], handSize: 15, dogSize: 3, handfulSizes: [8, 10, 13], packetSize: 3 }
} as const;

export function isPlayerCount(value: number): value is PlayerCount {
    return value === 3 || value === 4 || value === 5;
}

export type Seat<Players extends PlayerCount> = typeof variants[Players]['seats'][number];
export type HandfulThreshold<Players extends PlayerCount> = typeof variants[Players]['handfulSizes'][number];

export function variant<Players extends PlayerCount>(players: Players): typeof variants[Players] {
    return variants[players];
}

export const { seats, handSize, dogSize } = variant(4);
export const nextSeat = (seat: PlayerId, players: PlayerCount = 4): PlayerId =>
    variant(players).seats[(seat + 1) % players]!;
