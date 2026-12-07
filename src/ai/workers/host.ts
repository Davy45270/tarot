import { aiLevels } from '../levels.js';
import { decisionClock } from './budget.js';
import type { AiRequest, AiReply, Decision } from './protocol.js';

export function decide({ view, level, memory, deadline }: AiRequest, now = decisionClock): Decision {
    return aiLevels[level].create()(view, memory, { deadline, now });
}

export function createAiHost(post: (reply: AiReply) => void, now = decisionClock) {
    return (request: AiRequest) => {
        const { id, hash } = request;
        let reply: AiReply;
        try {
            reply = { id, hash, decision: decide(request, now) };
        } catch (error) {
            reply = { id, hash, error: String(error) };
        }
        post(reply);
    };
}
