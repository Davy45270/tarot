import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { manifest } from './pwa-manifest.js';

export default defineConfig({
    base: './',
    worker: { format: 'es' },
    build: { outDir: 'dist/web', emptyOutDir: true },
    plugins: [react(), VitePWA({
        strategies: 'generateSW',
        registerType: 'autoUpdate',
        injectRegister: 'script',
        manifest,
        workbox: {
            cacheId: 'opencade-tarot',
            clientsClaim: true,
            skipWaiting: true,
            cleanupOutdatedCaches: true,
            globPatterns: ['**/*.{html,js,css,png,svg,webmanifest}']
        }
    })]
});
