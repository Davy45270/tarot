import { createAiHost } from '../../src/ai/workers/host.js';
import type { AiReply, AiRequest } from '../../src/ai/workers/protocol.js';

export class TestAiWorker {
    onmessage: ((event: MessageEvent<AiReply>) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null;
    readonly requests: AiRequest[] = [];
    terminated = false;

    postMessage(request: AiRequest): void {
        this.requests.push(structuredClone(request));
    }

    terminate(): void {
        this.terminated = true;
    }

    reply(request = this.requests[0]!): void {
        createAiHost(reply => this.onmessage?.(new MessageEvent('message', { data: reply })))(request);
    }
}
