import AxeBuilder from '@axe-core/playwright';
import type { AiReply, AiRequest } from '../../src/ai/workers/protocol.js';
import { cardLabel } from '../../src/ui/cards/cards.js';
import { act, humanView, start, step } from '../../src/ui/game/controller.js';
import { expect, test, type Locator } from '@playwright/test';

declare global {
    interface Window {
        violationsCsp: string[];
        workerMeasurement: {
            started: number; finished: number; intervals: { start: number; end: number }[]; tasks: PerformanceEntry[];
        };
    }
}

test('Enchaîne une Petite humaine, joue trois plis et ouvre les scores sans violation CSP', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
        window.violationsCsp = [];
        document.addEventListener('securitypolicyviolation', event => {
            window.violationsCsp.push(`${event.violatedDirective} ${event.blockedURI}`);
        });
    });
    const press = (locator: Locator) => info.project.use.hasTouch ? locator.tap() : locator.click();
    // Les cartes de la main se chevauchent sur ordinateur : viser la bande visible, pas le centre.
    const visibleStrip = { position: { x: 12, y: 24 } };
    const pressCard = (locator: Locator) => info.project.use.hasTouch ? locator.tap(visibleStrip) : locator.click(visibleStrip);
    await page.goto('./?seed=table-0&ia=table-0&vitesse=instantanee');
    await press(page.getByRole('button', { name: 'Nouvelle partie' }));
    await press(page.getByRole('button', { name: 'Petite', exact: true }));
    await expect(page.getByText('Chien révélé')).toBeVisible();
    await press(page.getByRole('button', { name: 'Continuer' }));
    await expect(page.getByTestId('hand-card')).toHaveCount(24);
    const candidates = page.locator('[data-testid=hand-card][data-jouable=oui]');
    await expect(candidates.first()).toBeVisible();
    const chosen = await candidates.evaluateAll(elements => elements.slice(0, 6).map(element => element.getAttribute('aria-label')!));
    for (const name of chosen) {
        const card = candidates.and(page.getByRole('button', { name, exact: true }));
        await expect(card).toBeVisible();
        await pressCard(card);
    }
    await press(page.getByRole('button', { name: 'Valider l’écart · 6/6' }));
    await press(page.getByRole('button', { name: 'Non', exact: true }));
    for (let played = 1; played <= 3; played++) {
        const first = candidates.and(page.locator(':enabled')).first();
        await expect(first).toBeVisible();
        await pressCard(first);
        await expect(first).toHaveAttribute('aria-pressed', 'true');
        await pressCard(first);
        await expect(page.getByText(`Donne 1/4 · Pli ${played + 1}/18`)).toBeVisible();
        await expect(page.getByTestId('hand-card')).toHaveCount(18 - played);
    }
    await press(page.getByRole('button', { name: 'Scores', exact: true }));
    await expect(page.getByRole('heading', { name: 'Scores' })).toBeVisible();
    expect(await page.evaluate(() => window.violationsCsp)).toEqual([]);
    expect(errors).toEqual([]);
});

test('Un choix de joueurs met à jour les donnes et respecte les paramètres de l’accueil', async ({ page }) => {
    await page.goto('./');
    const durations = page.getByLabel('Nombre de donnes');
    await expect(page.getByRole('button', { name: '4 joueurs', pressed: true })).toBeVisible();
    await expect(durations.locator('option')).toHaveText(['1', '4', '8', '16', 'Durée libre']);
    await expect(durations).toHaveValue('4');
    await durations.selectOption('8');
    for (const [count, options, defaultValue] of [
        [3, ['3', '6', '9', '15', 'Durée libre'], '3'],
        [5, ['5', '10', '15', 'Durée libre'], '5'],
        [4, ['1', '4', '8', '16', 'Durée libre'], '4']
    ] as const) {
        const toggle = page.getByRole('button', { name: `${count} joueurs` });
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await expect(durations.locator('option')).toHaveText([...options]);
        await expect(durations).toHaveValue(defaultValue);
        const box = (await toggle.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await durations.selectOption('libre');
    for (const count of [3, 5, 4]) {
        await page.getByRole('button', { name: `${count} joueurs` }).click();
        await expect(durations).toHaveValue('libre');
    }
    await durations.selectOption('1');
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await expect(page.locator('.contract small').first()).toHaveText('Donne 1/1');
    await page.goto('./?seed=table-libre&joueurs=3');
    await expect(page.getByRole('button', { name: '3 joueurs', pressed: true })).toBeVisible();
    await expect(durations).toHaveValue('3');
    await expect(page.getByLabel('Graine')).toHaveValue('table-libre');
});

test('Un joueur peut terminer une partie libre depuis les scores', async ({ page }) => {
    await page.goto('./?seed=table-libre&joueurs=3&vitesse=instantanee');
    await page.getByLabel('Nombre de donnes').selectOption({ label: 'Durée libre' });
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await expect(page.locator('.contract small').first()).toHaveText('Donne 1');
    await page.getByRole('button', { name: 'Scores', exact: true }).click();
    await page.getByRole('button', { name: 'Terminer la partie' }).click();
    await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Classement final' }).getByRole('columnheader')).toHaveCount(3);
    await page.reload();
    await page.getByRole('button', { name: 'Reprendre la partie' }).click();
    await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
});

function humanPetite() {
    for (let index = 0; index < 200; index++) {
        const seed = `petite-a-cinq-${index}`;
        let session = start(seed, 5, 5, 'amateur', seed);
        for (let bid = 0; bid < 4; bid++) session = step(session);
        if (session.state.dealer !== 0 || session.state.turn !== 0 || session.state.contract !== null || session.state.bids !== 4) continue;
        session = act(session, { type: 'bid', player: 0, bid: 'petite' });
        const call = humanView(session).legalActions.find(action => action.type === 'call');
        if (call) return { seed, card: cardLabel(call.card) };
    }
    throw new Error('Aucune Petite humaine trouvée');
}

test('Un preneur humain appelle à cinq, écarte trois cartes et joue le premier pli', async ({ page }, info) => {
    const { seed, card } = humanPetite();
    const press = (locator: Locator) => info.project.use.hasTouch ? locator.tap() : locator.click();
    const visibleStrip = { position: { x: 12, y: 24 } };
    const pressCard = (locator: Locator) => info.project.use.hasTouch ? locator.tap(visibleStrip) : locator.click(visibleStrip);
    await page.goto(`./?seed=${seed}&ia=${seed}&joueurs=5&vitesse=instantanee`);
    await press(page.getByRole('button', { name: 'Nouvelle partie' }));
    await press(page.getByRole('button', { name: 'Petite', exact: true }));
    await press(page.locator('.call-controls').getByRole('button', { name: card, exact: true }));
    await expect(page.locator('.contract')).toContainText(`Appel · ${card}`);
    await expect(page.getByText('Chien révélé')).toBeVisible();
    await expect(page.locator('.notice svg')).toHaveCount(3);
    await expect(page.getByText('Partenaire', { exact: true })).toHaveCount(0);
    await press(page.getByRole('button', { name: 'Continuer', exact: true }));
    await expect(page.getByTestId('hand-card')).toHaveCount(18);
    const candidates = page.locator('[data-testid=hand-card][data-jouable=oui]');
    const labels = await candidates.evaluateAll(elements => elements.slice(0, 3).map(element => element.getAttribute('aria-label')!));
    expect(labels).toHaveLength(3);
    for (const label of labels) await pressCard(candidates.and(page.getByRole('button', { name: label, exact: true })));
    await press(page.getByRole('button', { name: 'Valider l’écart · 3/3' }));
    const restart = page.getByRole('button', { name: 'Continuer', exact: true });
    const slam = page.getByRole('button', { name: 'Non', exact: true });
    await expect(slam.or(restart)).toBeVisible();
    if (await restart.isVisible()) await press(restart);
    await press(slam);
    const advanceTo = async (target: Locator) => {
        for (let index = 0; index < 5; index++) {
            await expect(target.or(restart).first()).toBeVisible();
            if (await target.isVisible()) return;
            await press(restart);
        }
        await expect(target).toBeVisible();
    };
    const legal = candidates.first();
    await advanceTo(legal);
    await expect(page.locator('.trick > div')).toHaveCount(4);
    await pressCard(legal);
    await expect(legal).toHaveAttribute('aria-pressed', 'true');
    await pressCard(legal);
    await expect(page.locator('.contract')).toContainText('Donne 1/5 · Pli 2/15');
    await expect(page.getByTestId('hand-card')).toHaveCount(14);
});

test('Un écran d’accueil et une table à cinq passent le contrôle d’accessibilité', async ({ page }) => {
    for (const path of ['./', './?exemple=encheres&joueurs=5']) {
        await page.goto(path);
        await expect(page.getByRole('button', { name: path === './' ? 'Nouvelle partie' : 'Passe', exact: true })).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
    }
});

test.describe('Calcul dans le Worker', () => {
    test.use({ serviceWorkers: 'block' });

    test('T12 Le Menu répond pendant trois recherches de Maître dans le Worker', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Les entrées longtask sont disponibles sur Chromium');
        await page.addInitScript(() => {
            const state: Window['workerMeasurement'] = window.workerMeasurement = { started: 0, finished: 0, intervals: [], tasks: [] };
            new PerformanceObserver(list => state.tasks.push(...list.getEntries())).observe({ entryTypes: ['longtask'] });
            const BrowserWorker = window.Worker;
            window.Worker = class extends BrowserWorker {
                override postMessage(request: AiRequest): void {
                    if (request.level === 'maitre' && request.view.phase === 'playing'
                        && request.view.legalActions.filter(action => action.type === 'play').length > 1) {
                        const start = performance.now();
                        state.started++;
                        this.addEventListener('message', ({ data }: MessageEvent<AiReply>) => {
                            if (!('decision' in data)) return;
                            state.finished++;
                            state.intervals.push({ start, end: performance.now() });
                        }, { once: true });
                    }
                    super.postMessage(request);
                }
            };
        });
        const measure = () => page.evaluate(() => {
            const state = window.workerMeasurement;
            const longTasks = state.tasks.filter(task => task.duration > 50 && state.intervals.some(({ start, end }) =>
                task.startTime < end && task.startTime + task.duration > start));
            return { started: state.started, finished: state.finished, longTasks: longTasks.map(task => task.duration) };
        });
        await page.goto('./?seed=mesure-0&ia=mesure-0&vitesse=instantanee');
        await page.getByLabel('Difficulté').selectOption('maitre');
        await page.getByRole('button', { name: 'Nouvelle partie' }).click();
        await page.getByRole('button', { name: 'Garde sans', exact: true }).click();
        await page.getByRole('button', { name: 'Oui', exact: true }).click();
        // L’annonce du chelem s’affiche comme un avis à acquitter avant le premier pli.
        await expect(page.getByText('Chelem annoncé par vous')).toBeVisible();
        await page.getByRole('button', { name: 'Continuer', exact: true }).click();
        // Sur cette donne, chaque adversaire a plusieurs piques quand le roi est entamé.
        const king = page.getByTestId('hand-card').and(page.getByRole('button', { name: cardLabel('pique:14'), exact: true }));
        await king.click({ position: { x: 12, y: 24 } });
        await king.click({ position: { x: 12, y: 24 } });
        const menu = page.getByRole('button', { name: 'Menu' });
        for (let turn = 1; turn <= 3; turn++) {
            await expect.poll(async () => (await measure()).started, { intervals: [25, 50] }).toBe(turn);
            const expanded = turn % 2 === 1;
            await menu.click();
            await expect(menu).toHaveAttribute('aria-expanded', String(expanded));
            expect((await measure()).finished).toBe(turn - 1);
            await expect.poll(async () => (await measure()).finished).toBe(turn);
        }
        expect((await measure()).longTasks).toEqual([]);
    });
});
