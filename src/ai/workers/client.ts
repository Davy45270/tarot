import { seedToState } from '../../engine/rng.js';
import { decisionClock, decisionDeadline, type Battery, type BatterySource } from './budget.js';
import { decide } from './host.js';
import type { AiReply, AiRequest, Decision, Position } from './protocol.js';

interface WorkerTransport {
    postMessage: (request: AiRequest) => void;
    terminate: () => void;
    onmessage: ((event: MessageEvent<AiReply>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
    onmessageerror: ((event: MessageEvent<unknown>) => void) | null;
}

function createWorker(): WorkerTransport | undefined {
    if (typeof Worker !== 'undefined') return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}

function positionHash({ view, level, memory }: Position): string {
    return seedToState(JSON.stringify([view, level, memory])).join('-');
}

export class AiClient {
    private cancelPending?: () => void;
    private sequence = 0;

    constructor(
        private readonly spawn = createWorker,
        private readonly now = decisionClock,
        // oxlint-disable-next-line eslint/no-restricted-globals -- Détection de la batterie côté navigateur.
        private readonly battery: BatterySource = typeof navigator === 'undefined' ? {} : navigator as BatterySource,
        private readonly guardMs = 5_000
    ) {}

    cancel(): void {
        this.cancelPending?.();
    }

    request({ view, level, memory }: Position, isCurrent: () => boolean): Promise<Decision | undefined> {
        this.cancel();
        const id = ++this.sequence;
        const hash = positionHash({ view, level, memory });
        return new Promise((resolve, reject) => {
            let worker: WorkerTransport | undefined;
            let battery: Battery | undefined;
            const active = () => this.cancelPending === finish;
            const finish = (decision?: Decision) => {
                if (!active()) return;
                this.cancelPending = undefined;
                clearTimeout(timer);
                worker?.terminate();
                resolve(decision);
            };
            const input = (deadline: number, decisionLevel = level): AiRequest =>
                ({ id, hash, view, level: decisionLevel, memory, deadline });
            const fallback = () => {
                if (!active()) return;
                if (!isCurrent()) {
                    finish();
                    return;
                }
                try {
                    const fallbackLevel = level === 'expert' || level === 'maitre' ? 'confirme' : level;
                    const deadline = decisionDeadline(fallbackLevel, this.now, battery);
                    finish(decide(input(deadline, fallbackLevel), this.now));
                } catch (error) {
                    reject(error instanceof Error ? error : new Error(String(error)));
                    finish();
                }
            };
            const timer = setTimeout(fallback, this.guardMs);
            this.cancelPending = finish;
            const send = (charge?: Battery) => {
                if (!active()) return;
                if (!isCurrent()) {
                    finish();
                    return;
                }
                battery = charge;
                const request = input(decisionDeadline(level, this.now, battery));
                try {
                    worker = this.spawn();
                    if (worker) {
                        worker.onmessage = ({ data }) => {
                            if (!active() || data.id !== id) return;
                            if (!isCurrent() || data.hash !== hash) finish();
                            else if ('decision' in data) finish(data.decision);
                            else fallback();
                        };
                        worker.onerror = fallback;
                        worker.onmessageerror = fallback;
                        worker.postMessage(request);
                    } else fallback();
                } catch {
                    fallback();
                }
            };
            if (this.battery.getBattery) {
                try {
                    void this.battery.getBattery().then(send, () => send());
                } catch {
                    send();
                }
            } else send();
        });
    }
}
