import type { AnswerValue } from '../../types';

// Resposta em edição de uma pergunta da tela Avaliar.
export interface AnswerDraft {
  value?: AnswerValue;
  reasonIds: string[];
  detail: string;
}

export const emptyAnswer: AnswerDraft = { reasonIds: [], detail: '' };
