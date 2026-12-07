import { expect, test } from '@playwright/test';

test('une installation démarre une donne hors ligne', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Service worker hors ligne vérifié sur Chromium');
    await page.goto('./?seed=table-0&ia=table-0&vitesse=instantanee');
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'OpenCade Tarot' })).toBeVisible();
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await page.getByRole('button', { name: 'Petite', exact: true }).click();
    await expect(page.getByText('Chien révélé')).toBeVisible();
});
