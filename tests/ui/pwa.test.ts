import { it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { VitePWA } from 'vite-plugin-pwa';
import { manifest } from '../../pwa-manifest.js';

it('declares the French app identity', () => {
    expect(manifest.name).toBe('OpenCade Tarot');
    expect(manifest.short_name).toBe('Tarot');
    expect(manifest.lang).toBe('fr');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('any');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
});
it('ships three PNG icons with the declared sizes', () => {
    expect(manifest.icons).toHaveLength(3);
    for (const icon of manifest.icons ?? []) {
        const bytes = readFileSync('public/' + icon.src);
        expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        const size = Number(icon.sizes?.split('x')[0]);
        expect(bytes.readUInt32BE(16)).toBe(size);
        expect(bytes.readUInt32BE(20)).toBe(size);
    }
});
it('configure un précache relatif et supprime les anciens précaches', async () => {
    const plugin = vi.fn<typeof VitePWA>().mockReturnValue([]);
    vi.doMock('vite-plugin-pwa', () => ({ VitePWA: plugin }));
    try {
        const { default: config } = await import('../../vite.config.js');
        expect(config).toHaveProperty('base', './');
        const options = plugin.mock.calls[0]?.[0];
        expect(options).toMatchObject({
            strategies: 'generateSW',
            workbox: {
                cacheId: 'opencade-tarot',
                globPatterns: ['**/*.{html,js,css,png,svg,webmanifest}']
            }
        });
        expect(options?.workbox?.runtimeCaching).toBeUndefined();
        expect(options?.workbox?.cleanupOutdatedCaches).toBe(true);
    } finally {
        vi.doUnmock('vite-plugin-pwa');
    }
});
