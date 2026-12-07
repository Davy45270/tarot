import { createAiHost } from './host.js';
import type { AiReply, AiRequest } from './protocol.js';

// oxlint-disable-next-line eslint/no-restricted-globals -- Point d’entrée dans le contexte du Worker.
const scope = self as unknown as {
    postMessage: (reply: AiReply) => void;
    onmessage: ((event: MessageEvent<AiRequest>) => void) | null;
};
const handle = createAiHost(reply => scope.postMessage(reply));
scope.onmessage = event => handle(event.data);
