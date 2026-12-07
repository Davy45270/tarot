import { beginnerErrorPercent, policy, type BidThresholds, type DiagnosticChoose } from '../src/ai/policy.js';
import { aiLevels, availableAiLevels, isAiLevel as isRegisteredLevel, type AiLevel as RegisteredLevel } from '../src/ai/levels.js';
import { chooseRandom } from '../src/ai/random.js';

const randomPolicy: DiagnosticChoose = (view, memory) => [...chooseRandom(view, memory), false];
const historicalThresholds: BidThresholds = [24, 31, 47, 60];
const penalizedAmateur = policy({ thresholds: [28, 35, 51, 64] });

type RegisteredPolicies = Record<RegisteredLevel, DiagnosticChoose>;
const registeredPolicies = Object.fromEntries(availableAiLevels.map(level =>
    [level.id, level.diagnostic])) as RegisteredPolicies;

export const policies = {
    ...registeredPolicies,
    'amateur-v02': policy({ thresholds: historicalThresholds }),
    random: randomPolicy,
    'amateur-penalite': penalizedAmateur,
    'debutant-sans-erreur': penalizedAmateur,
    'amateur-erreurs': policy({ errorPercent: beginnerErrorPercent }),
    'aleatoire-jeu': policy({ randomPlay: true })
} satisfies Record<string, DiagnosticChoose>;

export type AiLevel = keyof typeof policies;
export const isAiLevel = (value: string): value is AiLevel => Object.hasOwn(policies, value);

export function decisionBudget(level: AiLevel, started: number, now: () => number) {
    return isRegisteredLevel(level) ? { deadline: started + aiLevels[level].budgetMs, now } : undefined;
}

export type Budgets = Partial<Record<AiLevel, number>>;

export function budgetWithOverrides(budgets: Budgets) {
    return (level: AiLevel, started: number, now: () => number) => {
        const override = budgets[level];
        return override === undefined ? decisionBudget(level, started, now) : { deadline: started + override, now };
    };
}
