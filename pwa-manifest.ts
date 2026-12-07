import type { ManifestOptions } from 'vite-plugin-pwa';

export const manifest: Partial<ManifestOptions> = {
    name: 'OpenCade Tarot',
    short_name: 'Tarot',
    description: 'Une table de tarot à quatre, contre trois adversaires amateurs.',
    lang: 'fr',
    display: 'standalone',
    orientation: 'any',
    theme_color: '#102f2d',
    background_color: '#102f2d',
    start_url: './',
    scope: './',
    icons: [
        { src: 'icons/tarot-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icons/tarot-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: 'icons/tarot-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
};
