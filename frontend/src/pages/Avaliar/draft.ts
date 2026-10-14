// Resposta em edição de uma pergunta da tela Avaliar.
export interface AnswerDraft {
  optionId?: string; // opção escolhida (answer_options.id)
  reasonIds: string[];
  detail: string;
}

export const emptyAnswer: AnswerDraft = { reasonIds: [], detail: '' };

// Limites do texto final — os mesmos do backend (services/evaluation-rules.ts).
export const COMMENT_MAX = 1000;
export const REPORT_MIN = 10;
