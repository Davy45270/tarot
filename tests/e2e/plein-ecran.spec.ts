import { expect, test, type Locator } from '@playwright/test';
import { expectFullScreen } from './helpers/plein-ecran.js';

async function cardTargets(cards: Locator) {
    return cards.evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect();
        const hits = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('button') === element;
        const x = rect.left + .5;
        const y = rect.top + .5;
        let visibleWidth = 0;
        let visibleHeight = 0;
        while (visibleWidth < Math.floor(rect.width) && hits(x + visibleWidth, y + 22)) visibleWidth++;
        while (visibleHeight < Math.floor(rect.height) && hits(x + 22, y + visibleHeight)) visibleHeight++;
        return { width: rect.width, visibleWidth, visibleHeight, inViewport: rect.left >= 0 && rect.top >= 0
            && rect.right <= innerWidth && rect.bottom <= innerHeight };
    }));
}

const formats = [[390, 844], [360, 740], [390, 664], [412, 488], [844, 390], [1280, 800]] as const;
const fourPlayerFormats = [...formats, [390, 740], [412, 915]] as const;

test.describe('Géométrie des enchères', () => {
    test.use({ bypassCSP: true });

    const biddingFormats = [
        ...formats.map(([width, height]) => ({ width, height, font: 'par défaut' })),
        ...([[412, 488], [390, 664]] as const).map(([width, height]) => ({ width, height, font: 'DejaVu Sans' }))
    ];

    for (const [players, handSize] of [[3, 24], [4, 18], [5, 15]] as const) {
        for (const { width, height, font } of biddingFormats) {
            test(`Aux enchères, aucun badge ne recouvre les boutons · ${players} joueurs · ${width} × ${height} · ${font}`, async ({ page }) => {
                await page.setViewportSize({ width, height });
                await page.goto(`./?exemple=encheres&joueurs=${players}&vitesse=instantanee`);
                const table = page.getByTestId('table');
                const buttons = table.locator('.bidding-controls button');
                await expect(buttons).toHaveCount(5);
                await expect(table.locator('.opponent')).toHaveCount(players - 1);
                if (font === 'DejaVu Sans') {
                    await page.addStyleTag({ content: '.table-bidding * { font-family: "DejaVu Sans", Verdana, sans-serif !important }' });
                }
                await page.evaluate(() => document.fonts.ready.then(() => undefined));
                for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });

                const geometry = await table.evaluate(element => {
                    const badges = [...element.querySelectorAll('.opponent')];
                    return [...element.querySelectorAll('.bidding-controls button')].map(button => {
                        const bounds = button.getBoundingClientRect();
                        const gaps = badges.map(badge => {
                            const other = badge.getBoundingClientRect();
                            const x = Math.max(other.left - bounds.right, bounds.left - other.right);
                            const y = Math.max(other.top - bounds.bottom, bounds.top - other.bottom);
                            const separation = Math.max(x, y);
                            const gap = separation < 0 ? separation : Math.hypot(Math.max(0, x), Math.max(0, y));
                            return { badge: badge.querySelector('strong')!.textContent, gap };
                        });
                        return { label: button.textContent, size: Math.min(bounds.width, bounds.height), gaps };
                    });
                });
                for (const { label, size, gaps } of geometry) {
                    expect.soft(size, label).toBeGreaterThanOrEqual(44);
                    for (const { badge, gap } of gaps) {
                        expect.soft(gap, `${badge} · ${label}`).toBeGreaterThanOrEqual(6);
                    }
                }

                const hand = page.getByTestId('hand-card');
                await expect(hand).toHaveCount(handSize);
                for (const card of await cardTargets(hand)) {
                    expect(card.inViewport).toBe(true);
                    expect(card.visibleWidth).toBeGreaterThanOrEqual(44);
                    expect(card.visibleHeight).toBeGreaterThanOrEqual(width >= 760 ? 44 : 46);
                }
                expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]))
                    .toEqual([width, height]);
                const area = (await table.boundingBox())!;
                expect(area.width * area.height).toBeGreaterThanOrEqual(.95 * width * height);
            });
        }
    }
});

for (const [width, height] of fourPlayerFormats) {
    test(`la table et les 18 cibles restent dans la fenêtre ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('./?exemple=encheres&vitesse=instantanee');
        const table = page.getByTestId('table');
        const cards = page.getByTestId('hand-card');
        await expect(cards).toHaveCount(18);
        const area = await table.boundingBox();
        expect(area!.width * area!.height).toBeGreaterThanOrEqual(.95 * width * height);
        expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]))
            .toEqual([width, height]);
        const metrics = await cardTargets(cards);
        for (const card of metrics) {
            if (width === 1280) expect(card.width).toBeGreaterThanOrEqual(90);
            expect(card.inViewport).toBe(true);
            expect(card.visibleWidth).toBeGreaterThanOrEqual(44);
            expect(card.visibleHeight).toBeGreaterThanOrEqual(width >= 760 ? 44 : 46);
        }
    });
}

for (const [width, height] of [[844, 390], [412, 488], [390, 664]] as const) {
    test(`l’accueil tient dans la fenêtre ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('./');
        await expect(page.getByRole('button', { name: 'Règles et à propos' })).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]))
            .toEqual([width, height]);
    });
}

test.describe('Géométrie de l’accueil et des règles', () => {
    test.use({ bypassCSP: true });
    for (const [width, height] of formats.filter(([width]) => width < 1280)) {
        test(`L'accueil et les règles n'ont aucun vide de plus de 48 px à ${width} × ${height}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto('./');
            const surface = page.getByRole('main');
            const measure = async (screen: string, font: string) => {
                await page.evaluate(() => document.fonts.ready);
                const metrics = await surface.evaluate(element => {
                    const copy = element.querySelector('.rules-copy');
                    // Déplie la zone de défilement pour mesurer aussi les paragraphes hors écran.
                    const overflow = copy ? copy.scrollHeight - copy.clientHeight : 0;
                    const bands = [...element.querySelectorAll('h1, p, label, button, select, input, .crest svg')]
                        .flatMap(item => {
                            const { visibility, opacity } = getComputedStyle(item);
                            const rect = item.getBoundingClientRect();
                            if (visibility !== 'visible' || opacity === '0' || !rect.width || !rect.height) return [];
                            const offset = scrollY + (copy?.contains(item) ? copy.scrollTop : item.matches('h1') ? 0 : overflow);
                            return [{ top: rect.top + offset, bottom: rect.bottom + offset }];
                        }).sort((a, b) => a.top - b.top);
                    let largestGap = 0;
                    let bottom = 0;
                    for (const band of bands) {
                        largestGap = Math.max(largestGap, band.top - bottom);
                        bottom = Math.max(bottom, band.bottom);
                    }
                    const area = element.getBoundingClientRect();
                    const viewport = document.documentElement;
                    return {
                        largestGap: Math.max(largestGap, viewport.scrollHeight + overflow - bottom),
                        occupation: Math.min(area.width, innerWidth) * Math.min(area.height, innerHeight) / (innerWidth * innerHeight),
                        scrollWidth: viewport.scrollWidth
                    };
                });
                const context = `${screen} · ${font}`;
                expect.soft(metrics.largestGap, context).toBeLessThanOrEqual(48);
                expect.soft(metrics.occupation, context).toBeGreaterThanOrEqual(.95);
                expect.soft(metrics.scrollWidth, context).toBe(width);
            };
            for (const font of ['par défaut', 'DejaVu Sans']) {
                if (font === 'DejaVu Sans') {
                    await page.addStyleTag({ content: ':is(.home, .rules-sheet), :is(.home, .rules-sheet) h1 { font-family: "DejaVu Sans", Verdana, sans-serif !important }' });
                }
                await measure('Accueil', font);
                await page.getByRole('button', { name: 'Règles et à propos' }).click();
                await expect(surface.getByRole('heading', { name: 'Règles et à propos' })).toBeVisible();
                await measure('Règles', font);
                const copy = surface.getByRole('region', { name: 'Règles du jeu' });
                if (font === 'par défaut' && height !== 488) {
                    const overflow = await copy.evaluate(element => element.scrollHeight - element.clientHeight);
                    expect.soft(overflow, 'Défilement des règles avec la police par défaut').toBeLessThanOrEqual(1);
                }
                const hiddenPixels = await copy.evaluate(element => {
                    element.scrollTop = element.scrollHeight;
                    const viewport = element.getBoundingClientRect();
                    const lastParagraph = element.querySelector('p:last-child')!.getBoundingClientRect();
                    return Math.max(viewport.top - lastParagraph.top, lastParagraph.bottom - viewport.bottom);
                });
                expect(hiddenPixels, font).toBeLessThanOrEqual(1);
                await page.getByRole('button', { name: 'Retour à l’accueil' }).click();
            }
        });
    }
});

test('La main garde ses couleurs aux enchères et grise les cartes interdites en jeu', async ({ page }) => {
    await page.goto('./?exemple=encheres&vitesse=instantanee');
    const cards = page.getByTestId('hand-card');
    await expect(cards).toHaveCount(18);
    await expect(page.locator('.contract')).toHaveText('EnchèresDonne 1/1');
    expect(await cards.evaluateAll(elements => elements.every(element =>
        element.getAttribute('aria-disabled') === 'true'
        && !element.matches(':disabled')
        && getComputedStyle(element.querySelector('svg')!).filter === 'none'))).toBe(true);

    await page.goto('./?exemple=milieu&vitesse=instantanee');
    const heart = page.locator('.hand-card[aria-disabled="true"]').filter({ has: page.getByRole('img', { name: /de cœur/ }) }).first();
    await expect(heart.locator('text')).toHaveCSS('fill', 'rgb(163, 35, 54)');
    const filter = await heart.locator('svg').evaluate(svg => getComputedStyle(svg).filter);
    const grayscale = filter.match(/grayscale\(([\d.]+)(%?)\)/);
    expect(grayscale).not.toBeNull();
    expect(Number(grayscale?.[1]) / (grayscale?.[2] ? 100 : 1)).toBeGreaterThanOrEqual(.8);
});

for (const [width, height] of formats.filter(([width, height]) => width < height)) {
    for (const [example, heading] of [
        ['encheres', 'Enchères'], ['premier-pli', 'Pli 1/18'], ['milieu', 'Pli 9/18']
    ] as const) {
        test(`les éléments occupent la table en portrait à ${width} × ${height} (${example})`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto(`./?exemple=${example}&vitesse=instantanee`);
            const table = page.getByTestId('table');
            await expect(table.locator('.contract')).toContainText(heading);
            const { longestGap, trickWidths, handOverlaps, bids } = await table.evaluate(element => {
                const tableRect = element.getBoundingClientRect();
                const visible = '.contract, button, .opponent, .trick > div, .notice, .trick-result, .player-controls > span';
                const intervals = [...element.querySelectorAll(visible)].flatMap(item => {
                    const { visibility, opacity } = getComputedStyle(item);
                    const rect = item.getBoundingClientRect();
                    const top = Math.max(0, tableRect.top, rect.top);
                    const bottom = Math.min(innerHeight, tableRect.bottom, rect.bottom);
                    return visibility === 'visible' && opacity !== '0' && rect.width > 0 && bottom > top
                        ? [{ top, bottom }] : [];
                }).sort((a, b) => a.top - b.top);
                let coveredUntil = Math.max(0, tableRect.top);
                let longestGap = 0;
                for (const { top, bottom } of intervals) {
                    longestGap = Math.max(longestGap, top - coveredUntil);
                    coveredUntil = Math.max(coveredUntil, bottom);
                }
                const trickWidths = [...element.querySelectorAll('.trick > div')].map(card => card.getBoundingClientRect().width);
                const hand = [...element.querySelectorAll('.hand-card')].map(card => card.getBoundingClientRect());
                const handOverlaps = hand.some((card, index) => index >= 6 && hand[index - 6]!.bottom > card.top + .5);
                const bids = [...element.querySelectorAll('.bidding-controls button')].map(button => {
                    const { top, height } = button.getBoundingClientRect();
                    return { height, center: (top + height / 2 - tableRect.top) / tableRect.height };
                });
                return { bids, longestGap: Math.max(longestGap, Math.min(innerHeight, tableRect.bottom) - coveredUntil),
                    trickWidths, handOverlaps };
            });
            console.info(`${width} × ${height} · ${example} · ${longestGap.toFixed(2)} px (${(longestGap / height * 100).toFixed(2)} %)`);
            expect(longestGap).toBeLessThanOrEqual(height * .15);
            if (example === 'encheres' && height >= 664) {
                expect(bids).toHaveLength(5);
                console.info(`Enchères · centres à ${bids.map(bid => (100 * bid.center).toFixed(2)).join(', ')} %`);
                for (const bid of bids) {
                    expect(bid.height).toBeGreaterThanOrEqual(56);
                    expect(bid.center).toBeGreaterThanOrEqual(1 / 3);
                    expect(bid.center).toBeLessThanOrEqual(2 / 3);
                }
            }
            if (example !== 'encheres') expect(trickWidths.length).toBeGreaterThan(0);
            if (height >= 664) {
                for (const trickWidth of trickWidths) expect(trickWidth).toBe(96);
            }
            if (height >= 740) expect(handOverlaps).toBe(false);
        });
    }
}

const noticeFormats = [[320, 300], [300, 320]] as const;

async function continueAnnouncement(notice: Locator, message: string | RegExp) {
    await expect(notice).toContainText(message);
    const next = notice.getByRole('button', { name: 'Continuer', exact: true });
    const felt = await notice.locator('..').boundingBox();
    const box = await notice.boundingBox();
    await expect(next).toBeVisible();
    await expect(next, `Tapis : ${felt?.height} px, annonce : ${box?.height} px`).toBeInViewport({ ratio: 1 });
    await next.click();
}

for (const [width, height] of noticeFormats) {
    test(`le chien à trois joueurs reste accessible à ${width} × ${height}`, async ({ page }) => {
        // Atteindre l’annonce avant la rotation ou la réduction de la fenêtre.
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('./?seed=revue-chien-2&ia=revue-chien-2&joueurs=3&vitesse=instantanee');
        await page.getByRole('button', { name: 'Nouvelle partie' }).click();
        await expect(page.locator('.bid-bubble')).toHaveText(['Passe', 'Passe']);
        await page.getByRole('button', { name: 'Petite', exact: true }).click();
        const notice = page.locator('.notice');
        await expect(notice).toContainText('Chien révélé');
        await page.setViewportSize({ width, height });
        await expect(page.getByTestId('hand-card')).toHaveCount(24);
        await continueAnnouncement(notice, 'Chien révélé');
        await expect(page.getByRole('button', { name: /Valider l’écart/ })).toBeVisible();
    });

    for (const [players, handSize, dogSize] of [[4, 18, 6], [5, 15, 3]] as const) {
        test(`les annonces adverses à ${players} joueurs restent accessibles à ${width} × ${height}`, async ({ page }) => {
            const seed = `annonce-${players}-0`;
            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto(`./?seed=${seed}&ia=${seed}&joueurs=${players}&vitesse=instantanee`);
            await page.getByRole('button', { name: 'Nouvelle partie' }).click();
            await page.getByRole('button', { name: 'Passe', exact: true }).click();
            const notice = page.locator('.notice');
            const call = /appelle le roi/i;
            await expect(notice).toContainText(players === 5 ? call : 'Chien révélé');
            await page.setViewportSize({ width, height });
            await expect(page.getByTestId('hand-card')).toHaveCount(handSize);
            if (players === 5) await continueAnnouncement(notice, call);
            await expect(notice.locator('svg')).toHaveCount(dogSize);
            await continueAnnouncement(notice, 'Chien révélé');
            await expect(notice.getByText('Chien révélé')).toHaveCount(0);
        });
    }
}

test('les 24 cibles restent accessibles pendant l’écart en portrait compact', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 488 });
    await page.goto('./?seed=table-0&ia=table-0&vitesse=instantanee');
    await page.getByRole('button', { name: 'Nouvelle partie' }).click();
    await page.getByRole('button', { name: 'Petite', exact: true }).click();
    await page.getByRole('button', { name: 'Continuer' }).click();
    const cards = page.getByTestId('hand-card');
    await expect(cards).toHaveCount(24);
    for (const card of await cardTargets(cards)) {
        expect(card.inViewport).toBe(true);
        expect(card.visibleWidth).toBeGreaterThanOrEqual(44);
        expect(card.visibleHeight).toBeGreaterThanOrEqual(44);
    }
});

for (const [width, height] of fourPlayerFormats) {
    for (const [example, handSize, trickSize] of [['premier-pli', 18, 3], ['milieu', 10, 3], ['pli-complet', 9, 4]] as const) {
        test(`les cartes du pli restent dégagées à ${width} × ${height} (${example})`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto(`./?exemple=${example}&joueurs=4&vitesse=instantanee`);
            const table = page.getByTestId('table');
            const hand = page.getByTestId('hand-card');
            await expect(table.locator('.trick > div')).toHaveCount(trickSize);
            await expect(hand).toHaveCount(handSize);
            expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]))
                .toEqual([width, height]);
            const area = (await table.boundingBox())!;
            expect(area.width * area.height).toBeGreaterThanOrEqual(.95 * width * height);
            for (const card of await cardTargets(hand)) {
                expect(card.inViewport).toBe(true);
                expect(card.visibleWidth).toBeGreaterThanOrEqual(44);
                expect(card.visibleHeight).toBeGreaterThanOrEqual(width >= 760 ? 44 : 46);
            }
            const cards = await table.evaluate(element => {
                const center = (rect: DOMRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
                const hand = element.querySelector('.hand')!.getBoundingClientRect();
                const targets = ['.opponent.east', '.opponent.north', '.opponent.west']
                    .map(selector => center(element.querySelector(selector)!.getBoundingClientRect()));
                const obstacles = [...element.querySelectorAll('.opponent, .table-bar, .player-controls, .hand, .trick-result, .notice, .trick > div')];
                const trick = element.querySelector<HTMLElement>('.trick')!;
                trick.style.pointerEvents = 'auto';
                const positions = [...trick.children].map(card => {
                    const { left, right, top, bottom, width, height } = card.getBoundingClientRect();
                    const overlaps = obstacles.filter(obstacle => {
                        if (obstacle === card) return false;
                        const rect = obstacle.getBoundingClientRect();
                        return left < rect.right && right > rect.left && top < rect.bottom && bottom > rect.top;
                    }).map(obstacle => obstacle.className);
                    const seat = Number(card.getAttribute('data-joueur'));
                    const { x, y } = center(card.getBoundingClientRect());
                    const handDistance = Math.hypot(Math.max(hand.left - x, 0, x - hand.right),
                        Math.max(hand.top - y, 0, y - hand.bottom));
                    const distances = [handDistance, ...targets.map(target => Math.hypot(x - target.x, y - target.y))];
                    const indices = [...card.querySelectorAll('svg > text, svg > path:nth-of-type(2)')];
                    const indicesVisible = indices.length === 2 && indices.every(index => {
                        const rect = index.getBoundingClientRect();
                        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
                            ?.closest('[data-joueur]') === card && [rect.left + .5, rect.right - .5].every(x =>
                            [rect.top + .5, rect.bottom - .5].every(y =>
                                document.elementFromPoint(x, y)?.closest('[data-joueur]') === card));
                    });
                    return { seat, x, y, distances, width, height, overlaps, indicesVisible,
                        inViewport: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight };
                });
                trick.style.removeProperty('pointer-events');
                return positions;
            });
            const layoutLarge = width > height || height < 500;
            for (const card of cards) {
                if (layoutLarge && example !== 'premier-pli') {
                    expect(card.height, String(card.seat)).toBeGreaterThanOrEqual(90);
                } else expect(card.height, String(card.seat)).toBeGreaterThan(0);
                expect(card.inViewport, String(card.seat)).toBe(true);
                expect(card.overlaps, String(card.seat)).toEqual([]);
                expect(card.indicesVisible, String(card.seat)).toBe(true);
                // Comme à 3 et 5 joueurs : la carte est plus proche de son badge que des badges des autres joueurs. La main
                // (indice 0) n'est un repère que pour la carte du Sud : son rectangle couvre toute la largeur, et le pli
                // étalé en largeur du paysage compact la longe par construction.
                expect(card.distances[card.seat], String(card.seat)).toBeLessThan(
                    Math.min(...card.distances.filter((_, seat) => seat !== 0 && seat !== card.seat)));
            }
            if (example !== 'premier-pli') {
                const north = cards.find(card => card.seat === 2)!;
                const west = cards.find(card => card.seat === 3)!;
                const east = cards.find(card => card.seat === 1)!;
                const south = cards.find(card => card.seat === 0);
                console.info(`${width} × ${height} · ${example} · ${cards.map(card =>
                    `${card.seat}: (${card.x.toFixed(1)}, ${card.y.toFixed(1)})`).join(' · ')}`);
                if (south && layoutLarge) {
                    expect(north.x).toBeLessThan(width / 2);
                    expect(south.x).toBeGreaterThan(width / 2);
                }
                for (const card of cards) {
                    if (card !== north) expect(north.y).toBeLessThan(card.y);
                    if (card !== west) expect(west.x).toBeLessThan(card.x);
                    if (card !== east) expect(east.x).toBeGreaterThan(card.x);
                    if (south && card !== south) expect(south.y).toBeGreaterThan(card.y);
                }
            }
            const { width: cardWidth, height: cardHeight } = cards[0]!;
            console.info(`${width} × ${height} · ${example} · carte ${cardWidth.toFixed(2)} × ${cardHeight.toFixed(2)} px`);
        });
    }
}

for (const players of [3, 4, 5]) {
    for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
        test(`Sur bureau, le texte de la table fait au moins 16 px · ${players} joueurs · ${width} × ${height}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            const table = page.getByTestId('table');
            const checkLabels = async (selector: string, context: string) => {
                const labels = await table.locator(selector).all();
                expect(labels.length, `${context} · ${selector}`).toBeGreaterThan(0);
                for (const label of labels) {
                    await expect(label).toBeVisible();
                    const fontSize = await label.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
                    expect.soft(fontSize, `${context} · ${(await label.textContent())?.trim()}`).toBeGreaterThanOrEqual(16);
                }
            };
            for (const example of ['encheres', 'milieu', 'pli-complet'] as const) {
                await page.goto(`./?exemple=${example}&joueurs=${players}&vitesse=instantanee`);
                await expect(table.locator('.opponent')).toHaveCount(players - 1);
                await page.evaluate(() => document.fonts.ready);
                await checkLabels('.contract, .contract small, .table-bar button, .table-scores li, .opponent strong, .opponent span', example);
                if (example === 'encheres') {
                    await expect(table.locator('.bidding-controls button')).toHaveCount(5);
                    await checkLabels('.opponent .bid-bubble', example);
                    await checkLabels('.bidding-controls button', example);
                } else {
                    await expect(table.locator('.trick > div')).toHaveCount(example === 'milieu' ? players - 1 : players);
                    await checkLabels('.opponent small:not(.bid-bubble)', example);
                    if (players === 4) await checkLabels('.opponent .bid-bubble', example);
                    if (example === 'milieu') {
                        await expect(table.locator('.your-turn')).toHaveText('À vous');
                        await expect(table.getByRole('button', { name: 'Jouer', exact: true })).toBeVisible();
                        await checkLabels('.your-turn, .player-controls button', example);
                    } else {
                        await checkLabels('.trick-result', example);
                    }
                }

                const geometry = await table.evaluate(element => {
                    const groups = ['.opponent', 'button:not(.hand-card)', '.trick > div', '.hand-card'];
                    const items = groups.map(selector => [...element.querySelectorAll(selector)].map(item => ({
                        label: item.matches('.trick > div, .hand-card') ? item.className : item.textContent.trim(),
                        rect: item.getBoundingClientRect()
                    })));
                    const overlaps = items.flatMap((group, index) => group.flatMap(({ label, rect }) =>
                        items.slice(index + 1).flat().filter(({ rect: other }) =>
                            rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top
                        ).map(other => `${label} / ${other.label}`)));
                    return { overlaps, buttons: items[1]!.map(({ label, rect }) => ({
                        label, size: Math.min(rect.width, rect.height)
                    })) };
                });
                expect.soft(geometry.overlaps, example).toEqual([]);
                for (const { label, size } of geometry.buttons) {
                    expect.soft(size, `${example} · ${label}`).toBeGreaterThanOrEqual(44);
                }
            }
            if (players === 4) {
                await page.goto('./?exemple=encheres&joueurs=4&vitesse=instantanee');
                await table.getByRole('button', { name: 'Petite', exact: true }).click();
                await expect(table.locator('.notice')).toContainText('Chien révélé');
                await checkLabels('.notice p, .notice button', 'Chien révélé');
            }
        });
    }
}

for (const players of [3, 4, 5]) {
    test(`L’en-tête, les badges et le pli à ${players} joueurs restent lisibles à 1280 × 800`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        for (const [example, count] of [['premier-pli', players - 1], ['pli-complet', players]] as const) {
            await page.goto(`./?exemple=${example}&joueurs=${players}&vitesse=instantanee`);
            const table = page.getByTestId('table');
            const counter = table.locator('.trump-counter');
            if (!(await counter.isVisible())) {
                await page.getByRole('button', { name: 'Menu' }).click();
                await page.getByRole('button', { name: 'Paramètres' }).click();
                await page.getByLabel('Compteur d’atouts').check();
                await page.getByRole('button', { name: 'Retour à la table' }).click();
            }
            await expect(counter).toBeVisible();
            const badges = table.locator('.opponent');
            const cards = table.locator('.trick > div');
            await expect(badges).toHaveCount(players - 1);
            await expect(cards).toHaveCount(count);
            const labels = table.locator('.table-header :is(.contract, small, button, .trump-counter, .trump-counter summary), .opponent, .opponent :is(strong, span, small)');
            await expect(labels.first()).toBeVisible();
            for (const [label, size] of await labels.evaluateAll(elements =>
                elements.map(element => [element.textContent, Number.parseFloat(getComputedStyle(element).fontSize)] as const))) {
                expect(size, `${example} · ${label}`).toBeGreaterThanOrEqual(16);
            }
            for (const card of await cards.all()) {
                await expect(card).toBeInViewport({ ratio: 1 });
                expect((await card.boundingBox())!.height, example).toBeGreaterThanOrEqual(130);
            }
        }
    });
}

for (const names of [
    ['Vous', 'Est', 'Ouest'],
    ['Vous', 'Est', 'Nord', 'Ouest'],
    ['Vous', 'Est', 'Nord-Est', 'Nord-Ouest', 'Ouest']
]) {
    for (const [width, height] of [[320, 640], [320, 300], [640, 320]] as const) {
        test(`Les scores sur table à ${names.length} joueurs tiennent à ${width} × ${height}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto(`./?exemple=premier-pli&joueurs=${names.length}&vitesse=instantanee`);
            const table = page.getByTestId('table');
            for (const largeAndContrast of [false, true]) {
                if (largeAndContrast) {
                    await table.getByRole('button', { name: 'Menu' }).click();
                    await table.getByRole('button', { name: 'Paramètres' }).click();
                    await page.getByLabel('Grandes cartes').check();
                    await page.getByLabel('Contraste élevé').check();
                    await page.getByRole('button', { name: 'Retour à la table' }).click();
                    await expect(table).toHaveClass(/table-large-cards.*table-high-contrast/);
                }

                const totals = table.getByRole('list', { name: 'Scores cumulés' });
                await expect(totals.getByRole('listitem')).toHaveText(names.map(name => `${name} 0`));
                await expect(table.getByRole('button', { name: 'Scores', exact: true })).toBeVisible();
                expect(await table.evaluate(element => {
                    const entries = [...element.querySelectorAll('.table-scores li')];
                    const obstacles = [...element.querySelectorAll('.contract, .table-bar button, .opponent, .trick > div, .player-controls, .hand')];
                    const overlaps = (a: DOMRect, b: DOMRect) =>
                        a.left < b.right - .5 && a.right > b.left + .5 && a.top < b.bottom - .5 && a.bottom > b.top + .5;
                    return entries.every((entry, index) => {
                        const bounds = entry.getBoundingClientRect();
                        return bounds.width > 0 && bounds.height > 0
                            && bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight
                            && [...obstacles, ...entries.slice(index + 1)].every(other => !overlaps(bounds, other.getBoundingClientRect()));
                    });
                })).toBe(true);
                expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
            }
        });
    }
}

for (const [players, handSize] of [[3, 24], [5, 15]] as const) {
    for (const [width, height] of [...formats, [412, 915]] as const) {
        for (const [example, tricks] of [['encheres', 0], ['premier-pli', 0], ['milieu', 8], ['pli-complet', 9]] as const) {
            test(`Un exemple à ${players} joueurs tient en plein écran à ${width} × ${height} (${example})`, async ({ page }) => {
                await page.setViewportSize({ width, height });
                await page.goto(`./?exemple=${example}&joueurs=${players}&vitesse=instantanee`);
                const table = page.getByTestId('table');
                const hand = page.getByTestId('hand-card');
                const cards = table.locator('.trick > div');
                await expect(hand).toHaveCount(handSize - tricks);
                await expect(table.locator('.opponent')).toHaveCount(players - 1);
                await expect(cards).toHaveCount(example === 'encheres' ? 0 : example === 'pli-complet' ? players : players - 1);
                expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]))
                    .toEqual([width, height]);
                const box = (await table.boundingBox())!;
                expect(box.width * box.height).toBeGreaterThanOrEqual(.95 * width * height);

                for (const card of await cardTargets(hand)) {
                    expect(card.inViewport).toBe(true);
                    expect(card.visibleWidth).toBeGreaterThanOrEqual(44);
                    expect(card.visibleHeight).toBeGreaterThanOrEqual(width >= 760 ? 44 : 46);
                    if (width === 1280) expect(card.width).toBeGreaterThanOrEqual(90);
                }

                const geometry = await table.evaluate(element => {
                    const rect = (item: Element) => item.getBoundingClientRect();
                    const rectangles = (selector: string) => [...element.querySelectorAll(selector)].map(rect);
                    const overlaps = (a: DOMRect, b: DOMRect) =>
                        a.left < b.right - .5 && a.right > b.left + .5 && a.top < b.bottom - .5 && a.bottom > b.top + .5;
                    const opponents = [...element.querySelectorAll<HTMLElement>('.opponent')];
                    const cards = [...element.querySelectorAll<HTMLElement>('.trick > div')];
                    const obstacles = rectangles('.opponent, .table-bar, .player-controls, .hand, .trick-result, .notice, .bidding-controls button');
                    const handCards = rectangles('.hand-card');
                    const hand = rect(element.querySelector('.hand')!);
                    const occupied = rectangles('.contract, button, .opponent, .trick > div, .notice, .trick-result, .player-controls > span')
                        .filter(item => item.width > 0 && item.height > 0).sort((a, b) => a.top - b.top);
                    let covered = 0;
                    let gap = 0;
                    for (const item of occupied) {
                        gap = Math.max(gap, item.top - covered);
                        covered = Math.max(covered, item.bottom);
                    }
                    return {
                        gap: Math.max(gap, innerHeight - covered),
                        buttons: rectangles('button').map(button => Math.min(button.width, button.height)),
                        handOverlaps: handCards.some((card, index) => handCards.slice(index + 1).some(other => overlaps(card, other))),
                        cards: cards.map((card, index) => {
                            const a = rect(card);
                            const x = a.left + a.width / 2;
                            const y = a.top + a.height / 2;
                            const seat = card.dataset.joueur;
                            const distances = opponents.map(opponent => {
                                const b = rect(opponent);
                                return { seat: opponent.dataset.siege, distance: Math.hypot(x - b.left - b.width / 2, y - b.top - b.height / 2) };
                            });
                            const closestRival = Math.min(...distances.filter(item => item.seat !== seat).map(item => item.distance));
                            const ownDistance = seat === '0' ? Math.hypot(Math.max(hand.left - x, 0, x - hand.right), Math.max(hand.top - y, 0, y - hand.bottom))
                                : distances.find(item => item.seat === seat)!.distance;
                            return { seat, closestRival, ownDistance,
                                overlaps: obstacles.some(item => overlaps(a, item)) || cards.slice(index + 1).some(other => overlaps(a, rect(other))),
                                inside: a.left >= 0 && a.right <= innerWidth && a.top >= 0 && a.bottom <= innerHeight };
                        }),
                        bids: rectangles('.bidding-controls button').map(button => ({
                            center: (button.top + button.height / 2) / innerHeight, height: button.height
                        }))
                    };
                });
                expect(geometry.gap).toBeLessThanOrEqual(height * .15);
                for (const target of geometry.buttons) expect(target).toBeGreaterThanOrEqual(44);
                expect(geometry.handOverlaps).toBe(false);
                for (const card of geometry.cards) {
                    expect(card.inside, card.seat).toBe(true);
                    expect(card.overlaps, card.seat).toBe(false);
                    expect(card.ownDistance, card.seat).toBeLessThan(card.closestRival);
                }
                if (example === 'encheres' && width < height && height >= 664) {
                    expect(geometry.bids).toHaveLength(5);
                    for (const bid of geometry.bids) {
                        expect(bid.height).toBeGreaterThanOrEqual(56);
                        expect(bid.center).toBeGreaterThanOrEqual(1 / 3);
                        expect(bid.center).toBeLessThanOrEqual(2 / 3);
                    }
                }
            });
        }
    }
    for (const [width, height] of formats) {
        test(`Un exemple de score à ${players} joueurs reste lisible à ${width} × ${height}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto(`./?exemple=score&joueurs=${players}&vitesse=instantanee`);
            await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
            await expect(page.getByRole('table', { name: 'Classement final' }).getByRole('columnheader')).toHaveCount(players);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        });
    }
}

for (const [players, handSize] of [[3, 24], [4, 18], [5, 15]] as const) {
    for (const [width, height] of [[320, 300], [300, 320]] as const) {
        test(`La main en grandes cartes tient à ${players} joueurs · ${width} × ${height}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto(`./?exemple=premier-pli&joueurs=${players}&vitesse=instantanee`);
            const table = page.getByTestId('table');
            await table.getByRole('button', { name: 'Menu' }).click();
            await table.getByRole('button', { name: 'Paramètres' }).click();
            await page.getByLabel('Grandes cartes').check();
            await page.getByRole('button', { name: 'Retour à la table' }).click();
            await expect(table).toHaveClass(/table-large-cards/);

            const cards = table.getByTestId('hand-card');
            await expect(cards).toHaveCount(handSize);
            const targets = await cardTargets(cards);
            const reachable = targets.filter(card => card.inViewport && card.visibleWidth >= 44 && card.visibleHeight >= 23);
            expect(reachable, `${reachable.length}/${handSize} cartes dans la fenêtre avec une cible tactile`).toHaveLength(handSize);
        });
    }
}

for (const [players, handSize] of [[3, 24], [5, 15]] as const) {
    test(`Les cibles de la main à ${players} joueurs restent visibles à 320 × 640 (premier-pli)`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(`./?exemple=premier-pli&joueurs=${players}&vitesse=instantanee`);
        const hand = page.getByTestId('hand-card');
        await expect(hand).toHaveCount(handSize);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        for (const card of await cardTargets(hand)) {
            expect(card.inViewport).toBe(true);
            expect(card.visibleWidth).toBeGreaterThanOrEqual(44);
            expect(card.visibleHeight).toBeGreaterThanOrEqual(46);
        }
    });
}

for (const [width, height] of formats) {
    for (const screen of ['accueil', 'règles', 'score'] as const) {
        test(`L’écran ${screen} remplit la fenêtre à ${width} × ${height}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.goto(screen === 'score' ? './?exemple=score' : './');
            if (screen === 'règles') await page.getByRole('button', { name: 'Règles et à propos' }).click();
            const surface = page.locator(screen === 'score' ? '.score-sheet' : 'main');
            await expect(surface.getByRole('heading', { level: 1 })).toHaveText({
                accueil: 'OpenCade Tarot', règles: 'Règles et à propos', score: 'Partie terminée'
            }[screen]);
            await expectFullScreen(surface, width, height);
            if (width >= 760 && screen !== 'règles') {
                const selectors = screen === 'accueil' ? ['.home-brand', '.home-controls'] : ['.score-ranking', '.score-rounds'];
                const [left, right] = await surface.locator(selectors.join(', ')).evaluateAll(elements =>
                    elements.map(element => element.getBoundingClientRect()));
                expect(left!.right).toBeLessThan(right!.left);
            }
            if (screen === 'règles') {
                const copy = surface.getByRole('region', { name: 'Règles du jeu' });
                const reachedEnd = await copy.evaluate(element => {
                    element.scrollTop = element.scrollHeight;
                    return element.scrollHeight - element.clientHeight - element.scrollTop <= 1;
                });
                expect(reachedEnd).toBe(true);
                await expect(surface.getByRole('button', { name: 'Retour à l’accueil' })).toBeInViewport({ ratio: 1 });
            }
        });
    }
}

test.describe('Géométrie des scores', () => {
    test.use({ bypassCSP: true });
    for (const players of [3, 4, 5]) {
        for (const [width, height] of [[390, 844], [360, 740], [844, 390], [412, 488]] as const) {
            test(`La feuille de score à ${players} joueurs présente des vides de 48 px au plus à ${width} × ${height}`, async ({ page }) => {
                await page.setViewportSize({ width, height });
                await page.goto(`./?exemple=score&joueurs=${players}&vitesse=instantanee`);
                const sheet = page.getByRole('region', { name: 'Feuille de score' });
                await expect(sheet.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
                await expect(sheet.getByRole('heading', { level: 2 })).toHaveCount(1);

                const measure = () => sheet.evaluate(element => {
                    const results = element.querySelector('.score-results')!;
                    const resultsBounds = results.getBoundingClientRect();
                    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                    const range = document.createRange();
                    const bands: { top: number; bottom: number }[] = [];
                    while (walker.nextNode()) {
                        const node = walker.currentNode;
                        if (!node.textContent?.trim() || getComputedStyle(node.parentElement!).visibility !== 'visible') continue;
                        range.selectNodeContents(node);
                        const inResults = results.contains(node);
                        for (const rect of range.getClientRects()) {
                            const top = Math.max(rect.top, inResults ? resultsBounds.top : 0);
                            const bottom = Math.min(rect.bottom, inResults ? resultsBounds.bottom : innerHeight);
                            if (rect.width > 0 && bottom > top) bands.push({ top, bottom });
                        }
                    }
                    bands.sort((a, b) => a.top - b.top);
                    let largestGap = 0;
                    let bottom = 0;
                    for (const band of bands) {
                        largestGap = Math.max(largestGap, band.top - bottom);
                        bottom = Math.max(bottom, band.bottom);
                    }
                    return {
                        largestGap: Math.max(largestGap, innerHeight - bottom),
                        overflow: results.scrollHeight - results.clientHeight
                    };
                });
                const geometry = await measure();
                expect.soft(geometry.overflow).toBeLessThanOrEqual(1);
                expect.soft(geometry.largestGap).toBeLessThanOrEqual(48);
                await page.addStyleTag({ content: '.score-sheet { font-family: "DejaVu Sans", Verdana, sans-serif !important; line-height: 1.35 }' });
                expect((await measure()).largestGap).toBeLessThanOrEqual(48);
            });
        }
    }
});
