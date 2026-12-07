import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('accueil et table sans violation sérieuse', async ({ page }) => {
    for (const path of ['./', './?exemple=encheres']) {
        await page.goto(path);
        await expect(page.getByRole('button', { name: path === './' ? 'Nouvelle partie' : 'Passe', exact: true })).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
    }
});

test('L’écran Paramètres respecte les contrôles axe', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Paramètres' }).click();
    await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
});
