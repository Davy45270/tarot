import { deck, isTrump, rankOf } from '../../engine/cards.js';
import type { PlayerCount, PlayerView } from '../../engine/index.js';

const total = deck.filter(isTrump).length;

export function countTrumps({ hand, journal }: Pick<PlayerView<PlayerCount>, 'hand' | 'journal'>) {
    const round = journal.slice(journal.findLastIndex(event => event.type === 'RoundStarted'));
    const played = round.flatMap(event => event.type === 'CardPlayed' && isTrump(event.card) ? [rankOf(event.card)] : [])
        .sort((left, right) => left - right);
    const discarded = round.find(event => event.type === 'DiscardValidated')?.trumps.length ?? 0;
    return { played, remaining: total - played.length - discarded - hand.filter(isTrump).length };
}
