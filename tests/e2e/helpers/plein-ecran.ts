import { expect, type Locator } from '@playwright/test';

export async function bounds(locator: Locator) {
    const rect = await locator.boundingBox();
    expect(rect).not.toBeNull();
    return rect!;
}

export async function expectFullScreen(surface: Locator, width: number, height: number) {
    const metrics = await surface.evaluate(element => {
        const selectors = 'h1, h2, p, li, th, td, dt, dd, label, button, select, input, svg';
        const visible = [...element.querySelectorAll(selectors)].flatMap(item => {
            const { visibility, opacity } = getComputedStyle(item);
            const rect = item.getBoundingClientRect();
            if (visibility !== 'visible' || opacity === '0' || !rect.width || !rect.height) return [];
            const clip = item.closest('.rules-copy, .score-results, .settings-controls')?.getBoundingClientRect();
            const top = Math.max(rect.top, clip?.top ?? 0);
            const bottom = Math.min(rect.bottom, clip?.bottom ?? innerHeight);
            return bottom > top ? [{ top, bottom, left: rect.left, right: rect.right }] : [];
        });
        const viewport = document.documentElement;
        return {
            gaps: [
                Math.min(...visible.map(item => item.left)),
                innerWidth - Math.max(...visible.map(item => item.right)),
                Math.min(...visible.map(item => item.top)),
                innerHeight - Math.max(...visible.map(item => item.bottom))
            ],
            root: [viewport.scrollWidth, viewport.scrollHeight],
            horizontalOverflow: [...element.querySelectorAll('.home-controls, .rules-copy, .score-results, .settings-controls')]
                .some(item => item.scrollWidth > item.clientWidth + 1),
            scoreOverflow: [...element.querySelectorAll('.score-results')]
                .some(item => item.scrollHeight > item.clientHeight + 1),
            targets: [...element.querySelectorAll('button, select, input')].map(control => {
                const { left, top, right, bottom, width, height } = control.getBoundingClientRect();
                return { width, height, scrollable: Boolean(control.closest('.settings-controls')), inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight };
            })
        };
    });
    expect(metrics.root).toEqual([width, height]);
    expect(metrics.horizontalOverflow).toBe(false);
    expect(metrics.scoreOverflow).toBe(false);
    for (const [index, gap] of metrics.gaps.entries()) {
        expect(gap).toBeGreaterThanOrEqual(0);
        expect(gap).toBeLessThanOrEqual(Math.max((index < 2 ? width : height) * .02, 24));
    }
    const box = await bounds(surface);
    expect(box.width).toBeGreaterThanOrEqual(.95 * width);
    expect(box.height).toBeGreaterThanOrEqual(.95 * height);
    for (const target of metrics.targets) {
        if (!target.scrollable) expect(target.inside).toBe(true);
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
    }
}
