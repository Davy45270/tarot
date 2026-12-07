import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/*.test.ts', 'tests/ui/*.test.{ts,tsx}'],
        pool: 'threads',
        maxWorkers: 2,
        silent: false,
        testTimeout: 30_000,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html', 'clover', 'json', 'json-summary'],
            include: ['src/engine/**/*.ts'],
            thresholds: { branches: 95 }
        }
    }
});
