import type { AnsweredOption, AnswerOption, AnswerType } from '../types';

// Tipos de resposta para os testes, como o admin cadastra (sql/018). Os ids
// das opções são iguais aos códigos ('otimo', 'nao'…) para as asserções
// ficarem legíveis.

function option(
  typeId: string,
  value: string,
  label: string,
  score: number,
  negative = false
): AnswerOption {
  return {
    id: value,
    answer_type_id: typeId,
    value,
    label,
    score,
    negative,
    position: 0,
    active: true,
  };
}

export const ESCALA: AnswerType = {
  id: 't-escala',
  code: 'escala',
  name: 'Ótimo a Péssimo',
  position: 10,
  options: [
    option('t-escala', 'otimo', 'Ótimo', 5),
    option('t-escala', 'bom', 'Bom', 4),
    option('t-escala', 'regular', 'Regular', 3),
    option('t-escala', 'ruim', 'Ruim', 2, true),
    option('t-escala', 'pessimo', 'Péssimo', 1, true),
  ],
};

export const SIM_NAO: AnswerType = {
  id: 't-sim-nao',
  code: 'sim_nao',
  name: 'Sim / Não',
  position: 20,
  options: [option('t-sim-nao', 'sim', 'Sim', 1), option('t-sim-nao', 'nao', 'Não', 0, true)],
};

// Opção como vem embutida numa resposta gravada (evaluation_answers.option)
export function answered(value: string): AnsweredOption {
  const o = [...ESCALA.options, ...SIM_NAO.options].find((x) => x.value === value);
  if (!o) throw new Error(`opção desconhecida nos testes: ${value}`);
  return { id: o.id, value: o.value, label: o.label, score: o.score, negative: o.negative };
}

// Opções como saem em QuestionReport.options
export const ESCALA_REPORT_OPTIONS: AnsweredOption[] = ESCALA.options.map((o) => answered(o.value));
