import { defineConfig, devices } from '@playwright/test';
const host = [127, 0, 0, 1].join('.');
const address = ['http:', '', `${host}:4193`].join('/');
export default defineConfig({
    testDir: 'tests/e2e',
    workers: 1,
    fullyParallel: false,
    timeout: 60_000,
    forbidOnly: Boolean(process.env.CI),
    use: { locale: 'fr-FR', baseURL: address },
    projects: [
        { name: 'chromium-mobile', use: { ...devices['Pixel 7'] } },
        { name: 'firefox-mobile', use: { browserName: 'firefox', viewport: { width: 412, height: 915 }, hasTouch: true } },
        { name: 'webkit-mobile', use: { ...devices['iPhone 13'] } },
        { name: 'chromium-desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 900 } } },
    ],
    webServer: { command: `npm run preview -- --host ${host} --port 4193 --strictPort`, url: address, reuseExistingServer: false }
});
