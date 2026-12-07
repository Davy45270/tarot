export const multipliers = { petite: 1, garde: 2, 'garde-sans': 4, 'garde-contre': 6 } as const;
export type Contract = keyof typeof multipliers;
export type Bid = Contract | 'pass';
const contracts = Object.keys(multipliers) as Contract[];

export function legalBids(current: Contract | null): Bid[] {
    const minimum = current === null ? 0 : multipliers[current];
    return ['pass', ...contracts.filter(contract => multipliers[contract] > minimum)];
}

export const takesDog = (contract: Contract): boolean => contract === 'petite' || contract === 'garde';
