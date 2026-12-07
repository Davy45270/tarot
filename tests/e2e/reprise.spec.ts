import { expect, test } from '@playwright/test';

test('retrouve l’écart et la sélection après rechargement', async ({ page }) => {
    await page.goto('./?seed=table-0&ia=table-0&vitesse=instantanee');
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await page.getByRole('button', { name: 'Petite', exact: true }).click();
    await page.getByRole('button', { name: 'Continuer' }).click();
    const first = page.locator('[data-testid=hand-card][data-jouable=oui]').first();
    await expect(first).toBeVisible();
    // Les cartes de la main se chevauchent sur ordinateur : viser la bande visible, pas le centre.
    await first.click({ position: { x: 12, y: 24 } });
    await expect(page.getByRole('button', { name: 'Valider l’écart · 1/6' })).toBeVisible();
    const card = await page.locator('.hand-card[aria-pressed="true"]').getAttribute('aria-label');
    await page.reload();
    await page.getByRole('button', { name: 'Reprendre la partie' }).click();
    await expect(page.getByTestId('hand-card')).toHaveCount(24);
    await expect(page.getByRole('button', { name: 'Valider l’écart · 1/6' })).toBeDisabled();
    await expect(page.getByRole('button', { name: card!, exact: true })).toHaveAttribute('aria-pressed', 'true');
});

for (const [players, hand] of [[3, 24], [5, 15]] as const) {
    test(`Un rechargement reprend la table à ${players} joueurs`, async ({ page }) => {
        await page.goto(`./?seed=reprise-variante&joueurs=${players}&vitesse=instantanee`);
        await page.getByRole('button', { name: 'Nouvelle partie' }).click();
        await expect(page.getByTestId('hand-card')).toHaveCount(hand);
        await page.reload();
        await page.getByRole('button', { name: 'Reprendre la partie' }).click();
        await expect(page.locator('.opponent')).toHaveCount(players - 1);
        await expect(page.getByTestId('hand-card')).toHaveCount(hand);
        await expect(page.locator('.contract')).toContainText(`Donne 1/${players}`);
    });
}

test('Un échec de sauvegarde laisse la table jouable et affiche un statut', async ({ page }) => {
    await page.addInitScript(() => {
        indexedDB.open = () => { throw new Error('Base indisponible'); };
    });
    await page.goto('./?seed=table-0&ia=table-0&vitesse=instantanee');
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    const status = page.getByRole('status').filter({ hasText: 'Sauvegarde impossible : la partie continue sans reprise garantie' });
    await expect(status).toBeVisible();
    await page.getByRole('button', { name: 'Petite', exact: true }).click();
    await expect(page.getByText('Chien révélé')).toBeVisible();
    await expect(status).toBeVisible();
});
