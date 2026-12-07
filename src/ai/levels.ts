import { chooseConfirmed, confirmedPolicy } from './confirmed.js';
import { chooseExpert, expertPolicy } from './expert.js';
import { chooseMaster, masterPolicy } from './master.js';
import { amateurPolicy, beginnerPolicy, chooseAmateur, chooseBeginner, type Choose, type DiagnosticChoose } from './policy.js';

function level<Id extends string>(id: Id, label: string, budgetMs: number, choose: Choose, diagnostic: DiagnosticChoose) {
    return { id, label, budgetMs, create: () => choose, diagnostic };
}

export const aiLevels = {
    debutant: level('debutant', 'Débutant', 20, chooseBeginner, beginnerPolicy),
    amateur: level('amateur', 'Amateur', 50, chooseAmateur, amateurPolicy),
    confirme: level('confirme', 'Confirmé', 150, chooseConfirmed, confirmedPolicy),
    expert: level('expert', 'Expert', 500, chooseExpert, expertPolicy),
    maitre: level('maitre', 'Maître', 1500, chooseMaster, masterPolicy)
};

export const availableAiLevels = Object.values(aiLevels);
export type AiLevel = (typeof availableAiLevels)[number]['id'];
export const defaultAiLevel: AiLevel = 'amateur';
export const isAiLevel = (value: unknown): value is AiLevel =>
    typeof value === 'string' && availableAiLevels.some(level => level.id === value);
