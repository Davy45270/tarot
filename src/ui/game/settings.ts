export const speeds = {
    lente: { label: 'Lente', turn: 800, trick: 1250, cancel: 1600 },
    normale: { label: 'Normale', turn: 420, trick: 760, cancel: 1000 },
    rapide: { label: 'Rapide', turn: 160, trick: 300, cancel: 450 },
    instantanee: { label: 'Instantanée', turn: 0, trick: 0, cancel: 0 }
} as const;

export type Speed = keyof typeof speeds;
export const isSpeed = (value: unknown): value is Speed =>
    typeof value === 'string' && Object.hasOwn(speeds, value);

export interface Settings {
    vitesse: Speed;
    surbrillance: boolean;
    compteur: boolean;
    mode: 'confirmer' | 'direct';
    uneLigne: boolean;
    gaucher: boolean;
    grandesCartes: boolean;
    contraste: boolean;
    vibrations: boolean;
}

export const defaultSettings: Readonly<Settings> = Object.freeze({
    vitesse: 'normale',
    surbrillance: true,
    compteur: false,
    mode: 'confirmer',
    uneLigne: false,
    gaucher: false,
    grandesCartes: false,
    contraste: false,
    vibrations: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
});

export function readSettings(value: unknown): Readonly<Settings> {
    if (typeof value !== 'object' || value === null) return defaultSettings;
    const saved = value as Partial<Settings>;
    if (!isSpeed(saved.vitesse) || saved.mode !== 'confirmer' && saved.mode !== 'direct') return defaultSettings;
    for (const key of ['surbrillance', 'compteur', 'uneLigne', 'gaucher', 'grandesCartes', 'contraste', 'vibrations'] as const) {
        if (typeof saved[key] !== 'boolean') return defaultSettings;
    }
    return {
        vitesse: saved.vitesse, mode: saved.mode, surbrillance: saved.surbrillance!, compteur: saved.compteur!,
        uneLigne: saved.uneLigne!, gaucher: saved.gaucher!, grandesCartes: saved.grandesCartes!,
        contraste: saved.contraste!, vibrations: saved.vibrations!
    };
}

export function animationTiming(speed: Speed, reducedMotion: boolean) {
    const effective = reducedMotion && (speed === 'lente' || speed === 'normale') ? 'rapide' : speed;
    const { turn, trick, cancel } = speeds[effective];
    return { turn, trick, cancel, skipCollect: reducedMotion || effective === 'instantanee' };
}
