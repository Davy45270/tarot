import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { AiReply, AiRequest } from '../../src/ai/workers/protocol.js';
import { seedToState } from '../../src/engine/rng.js';
import { contrast } from '../contrast.js';
import { bounds, expectFullScreen } from './helpers/plein-ecran.js';

const settingsButton = (page: Page) => page.getByRole('button', { name: 'Paramètres', exact: true });
const hand = (page: Page, playable: boolean) => page.locator(`[data-testid=hand-card][data-jouable=${playable ? 'oui' : 'non'}]`);
const counter = (page: Page) => page.locator('.trump-counter');
const formats = [[390, 844], [360, 740], [844, 390], [1280, 800]] as const;
const cardTap = { position: { x: 16, y: 25 } };

async function openTableSettings(page: Page) {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await settingsButton(page).click();
    await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
}

async function backToTable(page: Page) {
    await page.getByRole('button', { name: 'Retour à la table' }).click();
    await expect(page.getByTestId('table')).toBeVisible();
}

test('T01 ouvre les paramètres et propose la configuration de la nouvelle partie', async ({ page }) => {
    await page.goto('./');
    for (const [players, durations] of [[3, ['3', '6', '9', '15']], [4, ['1', '4', '8', '16']], [5, ['5', '10', '15']]] as const) {
        await page.getByRole('button', { name: `${players} joueurs` }).click();
        await expect(page.getByLabel('Nombre de donnes').locator('option')).toHaveText([...durations, 'Durée libre']);
    }
    await expect(page.getByLabel('Difficulté').locator('option')).toHaveText(['Débutant', 'Amateur', 'Confirmé', 'Expert', 'Maître']);
    await expect(page.getByLabel('Difficulté')).toHaveValue('amateur');
    await expect(page.getByLabel('Vitesse des animations')).toHaveValue('normale');
    await expect(page.getByLabel('Surbrillance des cartes légales')).toBeChecked();
    await expect(page.getByLabel('Compteur d’atouts')).not.toBeChecked();
    await settingsButton(page).click();
    await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
});

test('T03 applique le réglage au coup suivant sans changer de partie', async ({ page }) => {
    await page.goto('./?exemple=milieu');
    await expect(page.getByTestId('hand-card').first()).toBeVisible();
    const before = await page.getByTestId('hand-card').count();
    expect(before).toBeGreaterThan(0);
    const contract = (await page.locator('.contract').textContent())!;
    await openTableSettings(page);
    await page.getByLabel('Jeu direct').check();
    await backToTable(page);
    await expect(page.locator('.contract')).toHaveText(contract);
    await expect(page.getByTestId('hand-card')).toHaveCount(before);
    await hand(page, true).first().click(cardTap);
    await expect(page.getByTestId('hand-card')).toHaveCount(before - 1);
});

test('T04 la vitesse choisie retarde l’IA et le paramètre d’URL peut l’accélérer', async ({ page }) => {
    await page.addInitScript(() => {
        const BrowserWorker = window.Worker;
        window.Worker = class extends BrowserWorker {
            override postMessage(request: AiRequest): void {
                if (request.view.player === 1 && request.view.phase === 'bidding') {
                    document.documentElement.dataset.memoireEncheres = JSON.stringify(request.memory);
                    this.addEventListener('message', ({ data }: MessageEvent<AiReply>) => {
                        if ('decision' in data && data.id === request.id && data.hash === request.hash) {
                            document.documentElement.dataset.decisionEncheres = 'recue';
                        }
                    }, { capture: true, once: true });
                }
                super.postMessage(request);
            }
        };
    });
    const decisionReceived = () => expect(page.locator('html')).toHaveAttribute('data-decision-encheres', 'recue');
    const firstBid = page.locator('[data-siege="1"] .bid-bubble');
    await page.clock.install();
    await page.goto('./?seed=mesure-17&ia=mesure-vitesse&joueurs=3');
    await page.getByLabel('Vitesse des animations').selectOption('lente');
    await page.clock.pauseAt(new Date(Date.now() + 5000));
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    // Le Worker répond en temps réel pendant que l’horloge de la page reste figée.
    await decisionReceived();
    await expect(page.locator('html')).toHaveAttribute('data-memoire-encheres',
        JSON.stringify(seedToState(JSON.stringify(['mesure-vitesse', 1]))));
    await expect(page.locator('.opponent.active')).toHaveAttribute('data-siege', '1');
    await page.clock.runFor(799);
    await expect(firstBid).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(firstBid).toHaveText('Petite');

    await page.goto('./?seed=mesure-17&ia=mesure-vitesse&joueurs=3&vitesse=instantanee');
    await expect(page.getByLabel('Vitesse des animations')).toHaveValue('lente');
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await decisionReceived();
    await page.clock.runFor(50);
    await expect(firstBid).toHaveText('Petite');
});

test('T06 uniformise les cartes et annonce le refus sans jouer la carte', async ({ page }) => {
    await page.goto('./?exemple=milieu');
    await openTableSettings(page);
    await page.getByLabel('Surbrillance des cartes légales').uncheck();
    await backToTable(page);

    const appearance = (playable: boolean) => hand(page, playable).first().locator('svg').evaluate(element => {
        const { filter, transform } = getComputedStyle(element);
        return { filter, transform };
    });
    expect(await appearance(false)).toEqual({ filter: 'none', transform: 'none' });
    expect(await appearance(true)).toEqual(await appearance(false));
    const before = await page.getByTestId('hand-card').count();
    await hand(page, false).first().click(cardTap);
    await expect(page.getByRole('status')).toHaveText('Carte non autorisée');
    await expect(page.getByTestId('hand-card')).toHaveCount(before);
});

test('Le contraste élevé respecte la désactivation de la surbrillance', async ({ page }) => {
    await page.goto('./?exemple=milieu');
    await openTableSettings(page);
    await page.getByLabel('Contraste élevé').check();
    await page.getByLabel('Surbrillance des cartes légales').uncheck();
    await backToTable(page);

    const appearance = (playable: boolean) => hand(page, playable).first().locator('svg').evaluate(element => {
        const { filter, transform, outline } = getComputedStyle(element);
        return { filter, transform, outline };
    });
    expect(await appearance(false)).toEqual(await appearance(true));
});

test('T07 affiche le compteur dans son propre espace de l’en-tête', async ({ page }) => {
    for (const [width, height] of [[1280, 800], [390, 844], [390, 664]] as const) {
        await test.step(`${width} × ${height}`, async () => {
            await page.setViewportSize({ width, height });
            await page.goto('./?exemple=milieu');
            if (!(await counter(page).isVisible())) {
                await openTableSettings(page);
                await page.getByLabel('Compteur d’atouts').check();
                await backToTable(page);
            }
            await expect(counter(page)).toHaveText(/Atouts : \d+ tombés · \d+ hors de votre main/);
            await counter(page).locator('summary').click();
            await expect(counter(page).locator('.played-trumps')).toBeVisible();
            await expect(counter(page).locator('.played-trumps')).toHaveText(/^\d+(, \d+)*$/);
            const [box, header, bar, felt] = await Promise.all([
                bounds(counter(page)), bounds(page.locator('.table-header')),
                bounds(page.locator('.table-bar')), bounds(page.locator('.felt'))
            ]);
            expect(box.x).toBeGreaterThanOrEqual(header.x);
            expect(box.x + box.width).toBeLessThanOrEqual(header.x + header.width);
            expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
            expect(box.y + box.height).toBeLessThanOrEqual(felt.y);
            if (width < height) expect((await bounds(page.locator('.trick > div').first())).width).toBe(96);
        });
    }
});

test('T08 joue une carte légale en un appui et refuse une carte interdite en jeu direct', async ({ page }) => {
    await page.goto('./?exemple=milieu');
    await openTableSettings(page);
    await page.getByLabel('Jeu direct').check();
    await page.getByLabel('Surbrillance des cartes légales').uncheck();
    await backToTable(page);
    const before = await page.getByTestId('hand-card').count();
    await hand(page, false).first().click(cardTap);
    await expect(page.getByRole('status')).toHaveText('Carte non autorisée');
    await expect(page.getByTestId('hand-card')).toHaveCount(before);
    await hand(page, true).first().click(cardTap);
    await expect(page.getByTestId('hand-card')).toHaveCount(before - 1);
});

test('T17 L’écran Paramètres remplit la fenêtre et revient à son origine', async ({ page }) => {
    for (const [width, height] of formats) {
        await test.step(`${width} × ${height}`, async () => {
            await page.setViewportSize({ width, height });
            await page.goto('./');
            await settingsButton(page).click();
            const sheet = page.locator('main');
            await expect(sheet.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
            await expectFullScreen(sheet, width, height);
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
            expect(await sheet.locator('input, select').evaluateAll(elements => elements.every(element =>
                (element as HTMLInputElement | HTMLSelectElement).labels?.[0]?.textContent.trim()
            ))).toBe(true);
            const groups = sheet.locator('fieldset');
            await expect(groups.locator('legend')).toHaveText(['Partie', 'Jeu des cartes', 'Confort']);
            const maximumGap = await groups.evaluateAll(fields => Math.max(...fields.flatMap(field => {
                const controls = [...field.querySelectorAll('label')].map(label => label.getBoundingClientRect());
                return controls.slice(1).map((control, index) => control.top - controls[index]!.bottom);
            })));
            console.info(`${width} × ${height} · écart maximal ${maximumGap} px`);
            expect(maximumGap).toBeLessThanOrEqual(24);
            const [partie, cartes, confort] = await Promise.all([0, 1, 2].map(index => bounds(groups.nth(index))));
            expect(partie!.y + partie!.height).toBeLessThan(cartes!.y);
            if (width > height) expect(partie!.x + partie!.width).toBeLessThan(confort!.x);
            else expect(cartes!.y + cartes!.height).toBeLessThan(confort!.y);
            const back = page.getByRole('button', { name: 'Retour à l’accueil' });
            await sheet.getByLabel('Vibrations').scrollIntoViewIfNeeded();
            await expect(sheet.getByLabel('Vibrations')).toBeInViewport({ ratio: 1 });
            await expect(back).toBeInViewport({ ratio: 1 });
            await back.click();
            await expect(page.getByRole('heading', { name: 'OpenCade Tarot' })).toBeVisible();
        });
    }
    await page.goto('./?exemple=milieu');
    await openTableSettings(page);
    await backToTable(page);
});

async function configureTable(page: Page, ...labels: string[]) {
    await openTableSettings(page);
    for (const label of labels) await page.getByLabel(label, { exact: true }).check();
    await backToTable(page);
}

async function startOnCard(card: Locator) {
    await expect(card).toBeVisible();
    const rect = await bounds(card);
    return { x: rect.x + cardTap.position.x, y: rect.y + cardTap.position.y };
}

for (const pointer of ['souris', 'toucher'] as const) {
    test(`T09 glisse vers le tapis au pointeur ${pointer}`, async ({ page, browserName }) => {
        test.skip(pointer === 'toucher' && browserName !== 'chromium', 'Le protocole de Chromium simule un glissement tactile natif.');
        await page.setViewportSize({ width: 390, height: 844 });
        const cdp = pointer === 'toucher' ? await page.context().newCDPSession(page) : undefined;
        if (cdp) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
        const drag = async (card: Locator, dy: number, dx = 0, cancel = false) => {
            const start = await startOnCard(card);
            const end = { x: start.x + dx, y: start.y + dy };
            if (cdp) {
                try {
                    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
                    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
                    if (cancel) await expect(card).toHaveAttribute('style', /--drag-y: -/);
                } finally {
                    await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
                }
            } else {
                await page.mouse.move(start.x, start.y);
                await page.mouse.down();
                await page.mouse.move(end.x, end.y, { steps: 6 });
                await page.mouse.up();
            }
        };
        for (const direct of [false, true]) {
            await page.goto('./?exemple=milieu');
            if (direct) await configureTable(page, 'Jeu direct');
            const cards = page.getByTestId('hand-card');
            await expect(cards.first()).toBeVisible();
            const before = await cards.count();
            await drag(hand(page, true).first(), 0, 16);
            await expect(cards).toHaveCount(before);
            await expect(page.locator('.hand [aria-pressed=true]')).toHaveCount(0);
            await drag(hand(page, true).first(), -100, 180);
            await expect(cards).toHaveCount(before);
            await expect(page.locator('.hand [aria-pressed=true]')).toHaveCount(0);
            const upwards = async (card: Locator, cancel = false) => {
                const [start, rect, row] = await Promise.all([startOnCard(card), bounds(card), bounds(page.locator('.hand'))]);
                await drag(card, row.y - start.y - Math.ceil(rect.height / 3) - 2, 12, cancel);
            };
            await upwards(hand(page, false).first());
            await expect(page.getByRole('status')).toHaveText('Carte non autorisée');
            await expect(cards).toHaveCount(before);
            const playable = hand(page, true).first();
            if (cdp) {
                await upwards(playable, true);
                await expect(playable).not.toHaveAttribute('style', /--drag-y/);
                await expect(cards).toHaveCount(before);
            }
            await upwards(playable);
            await expect(cards).toHaveCount(before - 1);
        }
    });
}

test('La carte glissée reste visible au-dessus de la main sur une ligne', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./?exemple=milieu');
    await configureTable(page, 'Main sur une ligne');
    const cards = page.getByTestId('hand-card');
    const card = hand(page, true).first();
    await card.scrollIntoViewIfNeeded();
    const before = await cards.count();
    const start = await startOnCard(card);
    const row = await bounds(page.locator('.hand'));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, row.y - (await bounds(card)).height, { steps: 6 });
    const art = card.locator('svg');
    await expect(art).toBeInViewport({ ratio: 1 });
    const lifted = await bounds(art);
    expect(lifted.y + lifted.height).toBeLessThan(row.y);
    expect(await art.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    await page.mouse.up();
    await expect(cards).toHaveCount(before - 1);
});

test('T10 agrandit temporairement une carte au pointeur et au clavier', async ({ page }) => {
    await page.clock.install();
    await page.goto('./?exemple=milieu');
    await configureTable(page, 'Jeu direct');
    const card = hand(page, true).first();
    const { width } = await bounds(card);
    const name = (await card.getAttribute('aria-label'))!;
    const before = await page.getByTestId('hand-card').count();
    const dialog = page.getByRole('dialog', { name, exact: true });
    const point = await startOnCard(card);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.clock.runFor(450);
    await expect(dialog).toBeVisible();
    expect((await bounds(dialog.getByRole('img'))).width).toBeGreaterThanOrEqual(width * 2);
    await page.mouse.up();
    await expect(dialog).toHaveCount(0);

    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 12, point.y);
    await page.clock.runFor(450);
    await expect(dialog).toHaveCount(0);
    await page.mouse.up();

    await card.focus();
    await page.keyboard.down('Shift');
    await page.keyboard.down('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.keyboard.up('Enter');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Shift+Enter');
    await expect(dialog).toHaveCount(0);
    await expect(card).toBeFocused();
    await expect(card).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('hand-card')).toHaveCount(before);
});

async function expectReachable(cards: Locator) {
    await expect(cards.first()).toBeVisible();
    const result = await cards.evaluateAll(elements => elements.map(element => {
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const rect = element.getBoundingClientRect();
        const hand = element.parentElement!.getBoundingClientRect();
        // La partie supérieure reste visible dans une main à rangées superposées.
        const x = Math.max(rect.left, hand.left) + 18;
        return document.elementFromPoint(x, rect.top + 20)?.closest('.hand-card') === element;
    }));
    expect(result).toEqual(result.map(() => true));
}

test('T11 fait défiler une seule ligne de cartes sans déplacer la page', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('./?exemple=premier-pli&joueurs=3');
    const cards = page.getByTestId('hand-card');
    const row = page.locator('.hand');
    await expect(cards).toHaveCount(24);
    expect((await bounds(cards.last())).y).toBeGreaterThan((await bounds(cards.first())).y);
    await configureTable(page, 'Main sur une ligne');
    await expect(row).toHaveCSS('scroll-snap-type', 'x mandatory');
    await expect(cards.first()).toHaveCSS('touch-action', 'pan-x');
    const rows = await cards.evaluateAll(elements => new Set(elements.map(card => card.getBoundingClientRect().top)).size);
    expect(rows).toBe(1);
    await expectReachable(cards);
    expect(await row.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => [scrollX, scrollY, document.documentElement.scrollWidth, document.documentElement.scrollHeight]))
        .toEqual([0, 0, 360, 740]);
});

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    test(`T12 place Jouer dans le bon tiers à ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('./?exemple=milieu');
        const play = page.getByRole('button', { name: 'Jouer', exact: true });
        const center = async () => {
            const rect = await bounds(play);
            return rect.x + rect.width / 2;
        };
        await expect(play).toBeVisible();
        const firstCard = await bounds(page.getByTestId('hand-card').first());
        const felt = await bounds(page.locator('.felt'));
        expect(await center()).toBeGreaterThanOrEqual(2 * width / 3);
        await configureTable(page, 'Mode gaucher');
        expect(await center()).toBeLessThanOrEqual(width / 3);
        expect(await bounds(page.getByTestId('hand-card').first())).toEqual(firstCard);
        expect(await bounds(page.locator('.felt'))).toEqual(felt);
    });
}

for (const [width, height] of formats) {
    test(`T13 agrandit les cartes et garde toute la main atteignable à ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('./?exemple=premier-pli&joueurs=3');
        const cards = page.getByTestId('hand-card');
        await expect(cards).toHaveCount(24);
        const normal = (await bounds(cards.first())).width;
        await configureTable(page, 'Grandes cartes');
        for (const singleRow of [false, true]) {
            if (singleRow) await configureTable(page, 'Main sur une ligne');
            expect((await bounds(cards.first())).width).toBeGreaterThanOrEqual(normal * 1.25);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
            await expectReachable(cards);
        }
    });

    test(`T16 respecte les zones sûres avec les réglages combinés à ${width} × ${height}`, async ({ page, browserName }) => {
        await page.setViewportSize({ width, height });
        await page.goto('./?exemple=milieu');
        await configureTable(page, 'Grandes cartes', 'Mode gaucher', 'Main sur une ligne');
        const [top, right, bottom, left] = [9, 17, 23, 31];
        if (browserName === 'chromium') {
            const cdp = await page.context().newCDPSession(page);
            await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } });
        } else {
            // Les autres navigateurs n’exposent pas de commande pour simuler les variables env().
            await page.getByTestId('table').evaluate((element, values) => {
                for (const [side, value] of Object.entries(values)) element.style.setProperty(`--table-safe-${side}`, `${value}px`);
            }, { top, right, bottom, left });
        }
        const table = page.getByTestId('table');
        await expect(table).toHaveCSS('padding', `${top}px ${right}px ${bottom}px ${left}px`);
        for (const selector of ['.hand', '.player-controls']) {
            const rect = await bounds(page.locator(selector));
            expect(rect.x).toBeGreaterThanOrEqual(left);
            expect(rect.x + rect.width).toBeLessThanOrEqual(width - right);
            expect(rect.y).toBeGreaterThanOrEqual(top);
            expect(rect.y + rect.height).toBeLessThanOrEqual(height - bottom);
        }
        await expectReachable(page.getByTestId('hand-card'));
    });
}

test('T14 atteint 7:1 en contraste élevé et marque les cartes interdites par un motif', async ({ page }) => {
    await page.goto('./?exemple=milieu');
    await configureTable(page, 'Contraste élevé');
    const illegal = hand(page, false).first().locator('svg');
    await expect(illegal).toHaveCSS('outline-style', 'dashed');
    await expect(hand(page, true).first().locator('svg')).not.toHaveCSS('outline-style', 'dashed');
    const rgb = (color: string) => color.match(/\d+/g)!.map(Number);
    const check = (pairs: [string, string][]) => {
        expect(pairs.length).toBeGreaterThan(0);
        for (const [foreground, background] of pairs) expect(contrast(rgb(foreground), rgb(background))).toBeGreaterThanOrEqual(7);
    };
    check(await page.locator('.hand svg, .trick svg').evaluateAll(elements => elements.map(card => [
        getComputedStyle(card.querySelector('text')!).fill, getComputedStyle(card.querySelector('.card-face')!).fill
    ])));
    const commands = () => page.locator('.table-bar button, .player-controls button').evaluateAll(elements => elements.map(button => {
        const { color, backgroundColor } = getComputedStyle(button);
        return [color, backgroundColor] as [string, string];
    }));
    check(await commands());
    await hand(page, true).first().click(cardTap);
    await expect(page.getByRole('button', { name: 'Jouer', exact: true })).toBeEnabled();
    check(await commands());
});

test('T15 vérifie les vibrations du tour et du refus après un geste, puis la désactivation', async ({ page }) => {
    await page.addInitScript(() => {
        const pulses: number[] = [];
        // L’évaluation de scripts par Playwright peut elle-même activer le document.
        let hasBeenActive = false;
        window.addEventListener('click', event => { hasBeenActive ||= event.isTrusted; }, { capture: true });
        Object.defineProperty(navigator, 'userActivation', { value: { get hasBeenActive() { return hasBeenActive; } } });
        Object.defineProperty(window, 'recordedPulses', { value: pulses });
        Object.defineProperty(navigator, 'vibrate', {
            value: (duration: number) => { pulses.push(duration); return true; }
        });
    });
    const pulses = () => page.evaluate(() => (window as unknown as { recordedPulses: number[] }).recordedPulses);
    await page.goto('./?exemple=milieu');
    await expect(hand(page, false).first()).toBeVisible();
    expect(await pulses()).toEqual([]);
    const reject = async () => {
        const point = await startOnCard(hand(page, false).first());
        await page.mouse.click(point.x, point.y);
        await expect(page.getByRole('status')).toHaveText('Carte non autorisée');
    };
    await reject();
    await expect.poll(pulses).toEqual([25]);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Accueil', exact: true }).click();
    await page.getByRole('button', { name: 'Reprendre la partie' }).click();
    await expect.poll(pulses).toEqual([25, 35]);
    await openTableSettings(page);
    await page.getByLabel('Vibrations').uncheck();
    await backToTable(page);
    await page.reload();
    await reject();
    expect(await pulses()).toEqual([]);
});

test('T15 joue et signale les refus sans prise en charge des vibrations', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    await page.addInitScript(() => { Object.defineProperty(navigator, 'vibrate', { value: undefined }); });
    await page.goto('./?exemple=milieu');
    await openTableSettings(page);
    await expect(page.getByLabel('Vibrations')).not.toBeChecked();
    await page.getByLabel('Vibrations').check();
    await backToTable(page);
    await page.reload();
    const point = await startOnCard(hand(page, false).first());
    await page.mouse.click(point.x, point.y);
    await expect(page.getByRole('status')).toHaveText('Carte non autorisée');
    expect(errors).toEqual([]);
});

test('T18 joue le premier pli d’une nouvelle partie avec les réglages par défaut', async ({ page }) => {
    await page.goto('./?seed=table-0&ia=table-0');
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await page.getByRole('button', { name: 'Petite', exact: true }).click();
    await page.getByRole('button', { name: 'Continuer', exact: true }).click();
    const cards = page.getByTestId('hand-card');
    await expect(cards).toHaveCount(24);
    for (let index = 0; index < 6; index++) {
        await hand(page, true).and(page.locator('[aria-pressed=false]')).first().click(cardTap);
        await expect(page.getByRole('button', { name: `Valider l’écart · ${index + 1}/6` })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Valider l’écart · 6/6' }).click();
    await page.getByRole('button', { name: 'Non', exact: true }).click();
    await expect(cards).toHaveCount(18);
    const card = hand(page, true).first();
    await card.click(cardTap);
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(cards).toHaveCount(18);
    await page.getByRole('button', { name: 'Jouer', exact: true }).click();
    await expect(cards).toHaveCount(17);
    await expect(page.locator('.contract')).toContainText('Pli 2/18');
});
