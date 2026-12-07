import { expect, it, vi } from 'vitest';
import { AiClient } from '../src/ai/workers/client.js';
import { createAiHost } from '../src/ai/workers/host.js';
import { aiLevels, availableAiLevels } from '../src/ai/levels.js';
import { createGame, getPlayerView } from '../src/engine/index.js';
import { seedToState } from '../src/engine/rng.js';
import { start } from '../src/ui/game/controller.js';
import { TestAiWorker } from './fixtures/ai-worker.js';

const position = (level: (typeof availableAiLevels)[number]['id'] = 'confirme') => {
    const state = createGame({ players: 5, seed: 'décision privée' });
    return { view: getPlayerView(state, state.turn!), level, memory: seedToState('décision') };
};

it.each(['expert', 'maitre'] as const)('T10 Envoie uniquement la projection et les paramètres au Worker pour %s', async level => {
    const session = start('transport privé', 1, 5, level);
    const seat = session.state.turn!;
    const projected = { view: getPlayerView(session.state, seat), level: session.level, memory: session.memories[seat]! };
    const worker = new TestAiWorker();
    const client = new AiClient(() => worker, () => 1000, {});
    const result = client.request({ ...session, ...projected }, () => true);
    const { hash, ...posted } = worker.requests[0]!;
    expect(hash).toBe(seedToState(JSON.stringify([projected.view, level, projected.memory])).join('-'));
    expect(worker.requests).toHaveLength(1);
    expect(posted).toEqual({ ...projected, id: 1, deadline: 1000 + aiLevels[level].budgetMs });
    expect(worker.requests[0]!.view).not.toHaveProperty('seed');
    expect(worker.requests[0]!.view).not.toHaveProperty('dog');
    expect(worker.requests[0]!.view).not.toHaveProperty('hands');
    worker.reply();
    await expect(result).resolves.toEqual(aiLevels[level].create()(projected.view, projected.memory));
});

it.each([aiLevels.debutant, aiLevels.amateur, aiLevels.confirme])('T11 Le Worker et le repli donnent la même décision et mémoire avec $label', async level => {
    const input = position(level.id);
    const worker = new TestAiWorker();
    const withWorker = new AiClient(() => worker, () => 1000, {});
    const without = new AiClient(() => undefined, () => 1000, {});
    const result = withWorker.request(input, () => true);
    expect(worker.requests).toHaveLength(1);
    worker.reply();
    const expected = level.create()(input.view, input.memory);
    await expect(result).resolves.toEqual(expected);
    await expect(without.request(input, () => true)).resolves.toEqual(expected);
    expect(worker.terminated).toBe(true);
});

it.each(['sans Worker', 'sur erreur du Worker'])('T11 Borne le repli de Maître à la politique Confirmé %s', async scenario => {
    const worker = scenario === 'sans Worker' ? undefined : new TestAiWorker();
    const input = position('maitre');
    let time = 1000;
    const now = () => time;
    const client = new AiClient(() => worker, now, {});
    const choose = aiLevels.confirme.create();
    const expected = choose(input.view, input.memory);
    const policy = vi.fn<typeof choose>((view, memory, budget) => {
        expect(budget).toEqual({ deadline: time + 150, now });
        const decision = choose(view, memory, budget);
        time = budget!.deadline;
        return decision;
    });
    const factory = vi.spyOn(aiLevels.confirme, 'create').mockReturnValue(policy);
    try {
        let fallbackStart = time;
        const pending = client.request(input, () => true);
        if (worker) {
            time = worker.requests[0]!.deadline + 1;
            fallbackStart = time;
            worker.onerror?.(new Event('error') as ErrorEvent);
            expect(worker.terminated).toBe(true);
        }
        const decision = await pending;
        expect(policy).toHaveBeenCalledTimes(1);
        expect(time - fallbackStart).toBeLessThanOrEqual(150);
        expect(decision).toEqual(expected);
        expect(input.view.legalActions).toContainEqual(decision?.[0]);
    } finally {
        factory.mockRestore();
    }
});

it('T14 Annule la demande précédente et ignore sa réponse arrivée tardivement', async () => {
    const first = new TestAiWorker();
    const second = new TestAiWorker();
    const spawn = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const client = new AiClient(spawn, () => 1000, {});
    const older = client.request(position(), () => true);
    const newer = client.request(position(), () => true);
    expect(first.terminated).toBe(true);
    first.reply();
    await expect(older).resolves.toBeUndefined();
    second.reply();
    await expect(newer).resolves.toBeDefined();
});

it('T14 Refuse une empreinte erronée et une position devenue périmée', async () => {
    for (const staleHash of [true, false]) {
        const worker = new TestAiWorker();
        const client = new AiClient(() => worker, () => 1000, {});
        let current = true;
        const result = client.request(position(), () => current);
        const request = worker.requests[0]!;
        current = staleHash;
        worker.reply({ ...request, hash: staleHash ? 'périmé' : request.hash });
        await expect(result).resolves.toBeUndefined();
        expect(worker.terminated).toBe(true);
    }
});

it('T11 Le délai de garde arrête un Worker muet et rend une décision légale', async () => {
    vi.useFakeTimers();
    try {
        const worker = new TestAiWorker();
        const client = new AiClient(() => worker, () => 1000, {}, 200);
        const { view, level, memory } = position();
        const expected = aiLevels[level].create()(view, memory);
        const result = client.request({ view, level, memory }, () => true);
        await vi.advanceTimersByTimeAsync(200);
        await expect(result).resolves.toEqual(expected);
        expect(worker.terminated).toBe(true);
    } finally {
        vi.useRealTimers();
    }
});

it.each([
    { level: 0.19, charging: false, budget: 75 },
    { level: 0.20, charging: false, budget: 150 },
    { level: 0.19, charging: true, budget: 150 }
])('T15 Adapte le budget à $budget ms pour une charge de $level et branchement $charging', async ({ level, charging, budget }) => {
    const worker = new TestAiWorker();
    const now = vi.fn(() => 1234);
    const client = new AiClient(() => worker, now, { getBattery: () => Promise.resolve({ level, charging }) });
    const result = client.request(position(), () => true);
    await Promise.resolve();
    expect(worker.requests[0]?.deadline).toBe(1234 + budget);
    worker.reply();
    await expect(result).resolves.toBeDefined();
});

it('T15 Conserve le budget réduit après une erreur du Worker sur batterie faible', async () => {
    const worker = new TestAiWorker();
    let time = 1000;
    const now = () => time;
    const client = new AiClient(() => worker, now, {
        getBattery: () => Promise.resolve({ level: 0.19, charging: false })
    });
    const policy = vi.fn(aiLevels.confirme.create());
    const factory = vi.spyOn(aiLevels.confirme, 'create').mockReturnValue(policy);
    try {
        const input = position();
        const result = client.request(input, () => true);
        await Promise.resolve();
        expect(worker.requests[0]?.deadline).toBe(1075);
        time = 1030;
        worker.onerror?.(new Event('error') as ErrorEvent);
        await expect(result).resolves.toBeDefined();
        expect(policy).toHaveBeenCalledExactlyOnceWith(input.view, input.memory, { deadline: 1105, now });
    } finally {
        factory.mockRestore();
    }
});

it('T15 Une horloge deux fois plus lente réduit le travail sans dépasser l’échéance', () => {
    const input = { ...position(), id: 1, hash: 'position', deadline: 150 };
    const factory = vi.spyOn(aiLevels.confirme, 'create');
    const original = aiLevels.confirme.create();
    try {
        const runs = [1, 2].map(speed => {
            let time = 0;
            let iterations = 0;
            const now = () => time;
            const expected = original(input.view, input.memory);
            factory.mockReturnValue((view, memory, budget) => {
                const best = original(view, memory);
                expect(budget).toEqual({ deadline: 150, now });
                while (budget!.now() + 2 <= budget!.deadline) {
                    iterations++;
                    time += speed;
                }
                return best;
            });
            const post = vi.fn();
            createAiHost(post, now)(input);
            expect(post).toHaveBeenCalledExactlyOnceWith({ id: 1, hash: 'position', decision: expected });
            expect(input.view.legalActions).toContainEqual(expected[0]);
            expect(time).toBeLessThanOrEqual(input.deadline);
            return iterations;
        });
        expect(runs[0]).toBeGreaterThan(runs[1]!);
    } finally {
        factory.mockRestore();
    }
});
