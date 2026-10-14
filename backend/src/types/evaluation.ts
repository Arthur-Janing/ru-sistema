import { Meal } from './menu';

// Tipos da avaliação contínua por dimensões (RF05–RF11, RF13, RF14, RF16).
// Espelha as tabelas de sql/007_create_evaluations.sql.

export type QuestionKind = 'escala' | 'sim_nao';

// Texto final da avaliação: elogio/sugestão ou denúncia (canal avaliar/denunciar).
export type CommentKind = 'comentario' | 'denuncia';

export const SCALE_VALUES = ['otimo', 'bom', 'regular', 'ruim', 'pessimo'] as const;
export const YES_NO_VALUES = ['sim', 'nao'] as const;

export type ScaleValue = (typeof SCALE_VALUES)[number];
export type YesNoValue = (typeof YES_NO_VALUES)[number];
export type AnswerValue = ScaleValue | YesNoValue;

// Nota numérica de cada ponto da escala, usada nas médias dos gráficos.
export const SCALE_SCORES: Record<ScaleValue, number> = {
  otimo: 5,
  bom: 4,
  regular: 3,
  ruim: 2,
  pessimo: 1,
};

// Ruim ou Péssimo abrem os motivos ("O que aconteceu?").
export const NEGATIVE_SCALE_VALUES: readonly AnswerValue[] = ['ruim', 'pessimo'];

export interface QuestionReason {
  id: string;
  question_id: string;
  label: string;
  position: number;
  active: boolean;
}

export interface Question {
  id: string;
  code: string;
  dimension: string;
  prompt: string;
  kind: QuestionKind;
  negative_answer: YesNoValue | null;
  required: boolean;
  position: number;
  active: boolean;
  reasons: QuestionReason[];
}

// Payload de POST /evaluations (camelCase, como chega do frontend).
export interface SubmitAnswerInput {
  questionId: string;
  value: AnswerValue;
  reasonIds?: string[];
  detail?: string | null;
}

export interface SubmitEvaluationInput {
  mealDate: string;
  meal: Meal;
  answers: SubmitAnswerInput[];
  comment?: string | null;
  commentKind?: CommentKind | null;
  attachments?: { data: string }[];
  deviceId: string;
}

// Resposta já validada e normalizada, pronta para gravar.
export interface NormalizedAnswer {
  question_id: string;
  value: AnswerValue;
  detail: string | null;
  reason_ids: string[];
}

// RF08 — situação do tratamento de uma denúncia pelo admin (sql/014).
export const REPORT_TREATMENT_STATUSES = ['recebida', 'em_apuracao', 'resolvida'] as const;
export type ReportTreatmentStatus = (typeof REPORT_TREATMENT_STATUSES)[number];
export const REPORT_TREATMENT_LABELS: Record<ReportTreatmentStatus, string> = {
  recebida: 'Recebida',
  em_apuracao: 'Em apuração',
  resolvida: 'Resolvida',
};

// Tratamento da denúncia como sai da API (null para quem não é denúncia).
export interface ReportTreatment {
  status: ReportTreatmentStatus;
  note: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
}

// Linha de avaliação como vem do Supabase (select aninhado).
export interface EvaluationRow {
  id: string;
  meal_date: string;
  meal: Meal;
  comment: string | null;
  comment_kind: CommentKind | null;
  created_at: string;
  treatment_status?: ReportTreatmentStatus | null;
  treatment_note?: string | null;
  treatment_updated_at?: string | null;
  // embed do profiles pela FK: objeto (to-one) — a lista é só defesa, o
  // cliente sem tipos gerados tipa todo embed como lista
  treatment_updated_by?: { name: string } | { name: string }[] | null;
  evaluation_attachments?: { id: string; storage_path: string; content_type: string }[];
  evaluation_answers: {
    question_id: string;
    value: AnswerValue;
    detail: string | null;
    evaluation_answer_reasons: { reason_id: string }[];
  }[];
}

export interface EvaluationFilters {
  from: string;
  to: string;
  meal?: Meal;
  questionId?: string;
  reasonId?: string;
  commentKind?: CommentKind;
  // só faz sentido junto de commentKind = 'denuncia'
  treatmentStatus?: ReportTreatmentStatus;
}

// Linha de GET /evaluations (histórico): anexos já com URL assinada temporária.
// url = exibição inline; downloadUrl = mesma imagem, mas com
// Content-Disposition: attachment (RF08 — a CIAE pediu que a foto possa ser
// baixada, não só visualizada). treatment: situação/anotação da denúncia.
export type EvaluationListItem = Omit<
  EvaluationRow,
  | 'evaluation_attachments'
  | 'treatment_status'
  | 'treatment_note'
  | 'treatment_updated_at'
  | 'treatment_updated_by'
> & {
  attachments: { id: string; url: string | null; downloadUrl: string | null }[];
  treatment: ReportTreatment | null;
};

export interface QuestionReport {
  id: string;
  code: string;
  dimension: string;
  prompt: string;
  kind: QuestionKind;
  active: boolean;
  answered: number;
  counts: Partial<Record<AnswerValue, number>>;
  // escala: média de 1 a 5; sim_nao: fração (0–1) de respostas não negativas
  average: number | null;
  // a mesma média numa escala única de 0 (tudo Péssimo) a 100 (tudo Ótimo /
  // nenhum problema) — comparável entre dimensões e com a meta
  score: number | null;
  // Ótimo + Bom (escala) ou resposta não negativa (sim_nao) — "satisfeitos"
  positives: number;
  negatives: number;
  // importância: correlação (−1 a 1) entre a resposta desta pergunta e a da
  // experiência geral, na mesma avaliação; null com menos de 10 pares
  importance: number | null;
  reasons: { id: string; label: string; count: number }[];
}

// Resultado de uma pergunta "foco" dentro de um recorte (refeição, dia da
// semana, prato): quantas avaliações o recorte tem, quantas responderam a
// pergunta, a média (escala 1–5 ou fração 0–1 em sim_nao) e as negativas.
export interface BreakdownStats {
  evaluations: number;
  answered: number;
  average: number | null;
  negatives: number;
  // índice de satisfação (0–100) das avaliações do recorte
  index: number | null;
}

// Uma refeição servida (data + tipo) com índice baixo — a lista de
// "refeições críticas" do período.
export interface MealSlotReport {
  date: string;
  meal: Meal;
  evaluations: number;
  index: number | null;
  topReason: { label: string; count: number } | null;
  mainDish: string | null;
}

// Prato do cardápio (menu_entries) cruzado com as avaliações da mesma
// data + refeição — como o RU avalia o que serviu.
export interface DishReport extends BreakdownStats {
  mainDish: string;
  servings: number; // vezes que o prato entrou no cardápio no período
}

// Prato servido numa refeição, como vem de menu_entries (só o necessário
// para o cruzamento do relatório).
export interface MenuDish {
  date: string;
  meal: Meal;
  main_dish: string;
}

export interface EvaluationReport {
  filters: EvaluationFilters;
  totalEvaluations: number;
  withComment: number;
  reports: number; // avaliações com denúncia
  reportsOpen: number; // denúncias ainda não resolvidas (RF08)
  questions: QuestionReport[];
  // índice de satisfação do período (0–100): média, por avaliação, dos scores
  // das perguntas respondidas; meta configurável pelo admin (app_settings)
  index: { score: number | null; target: number; sampleSize: number };
  // por data da refeição: nº de avaliações, índice e média de cada pergunta
  daily: {
    date: string;
    evaluations: number;
    index: number | null;
    averages: Record<string, number>;
  }[];
  // por semana (segunda a domingo) — série estável para períodos longos
  weekly: {
    weekStart: string;
    evaluations: number;
    index: number | null;
    averages: Record<string, number>;
  }[];
  // refeições (data + tipo) com pior índice, com o motivo mais citado e o
  // prato servido — mínimo de 3 avaliações para entrar
  criticalMeals: MealSlotReport[];
  // pergunta usada nos recortes abaixo: a do filtro de indicador, senão a
  // experiência geral (null quando não há pergunta de escala cadastrada)
  focusQuestionId: string | null;
  byMeal: ({ meal: Meal } & BreakdownStats)[];
  // 0 = domingo … 6 = sábado (getUTCDay da data da refeição)
  byWeekday: ({ weekday: number; meals: Partial<Record<Meal, BreakdownStats>> } & BreakdownStats)[];
  // ranking dos pratos: usa a pergunta "comida" quando existe e nenhum
  // indicador foi filtrado (senão, a pergunta foco)
  dishes: { questionId: string | null; items: DishReport[] };
  // RF08 — andamento do tratamento das denúncias do período
  treatment: {
    recebida: number;
    em_apuracao: number;
    resolvida: number;
    // dias entre a denúncia e a resolução, média das resolvidas
    averageResolutionDays: number | null;
    // SLA de 7 dias: resolvidas dentro do prazo e abertas há mais tempo
    resolvedWithin7Days: number;
    openOver7Days: number;
    oldestOpenDays: number | null;
    withAttachments: number;
  };
  // engajamento com o canal: o que dá para medir sem identificar ninguém
  participation: {
    withAttachments: number;
    attachments: number;
    // avaliadas no mesmo dia da refeição (fuso do RU) — ajuda a calibrar a
    // janela retroativa
    sameDay: number;
    answersPerEvaluation: number | null;
  };
}
