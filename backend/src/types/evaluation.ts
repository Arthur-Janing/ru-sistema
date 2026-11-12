import { Meal } from './menu';

// Tipos da avaliação contínua por dimensões (RF05–RF11, RF13, RF14, RF16).
// Espelha as tabelas de sql/007_create_evaluations.sql e sql/018_answer_types.sql.

// Texto final da avaliação: elogio/sugestão ou denúncia (canal avaliar/denunciar).
export type CommentKind = 'comentario' | 'denuncia';

// Uma opção de resposta de um tipo (sql/018): rótulo mostrado no formulário,
// pontuação usada nas médias e se "indica problema" (abre os motivos e
// conta como resposta negativa).
export interface AnswerOption {
  id: string;
  answer_type_id: string;
  value: string; // código estável (ex.: otimo), gerado do rótulo
  label: string;
  score: number;
  negative: boolean;
  position: number;
  active: boolean;
}

// Tipo de resposta (escala) editável pelo admin — Ótimo…Péssimo, Sim/Não,
// Nota de 1 a 5 etc. As opções vêm na ordem de exibição.
export interface AnswerType {
  id: string;
  code: string;
  name: string;
  position: number;
  options: AnswerOption[];
}

// Faixa de pontuação de um tipo (menor e maior score das opções). Faixa de
// no máximo 1 ponto (Sim/Não) é lida como fração "% sem problema"; maior
// que isso, como média (ex.: "4,2 de 5").
export interface Scale {
  min: number;
  max: number;
}

export interface QuestionReason {
  id: string;
  question_id: string;
  label: string;
  position: number;
  active: boolean;
}

// Indicador da pergunta (sql/028): lista gerenciada na aba Perguntas.
export interface QuestionIndicator {
  id: string;
  name: string;
  position: number;
  active: boolean;
}

export interface Question {
  id: string;
  code: string;
  // nome do indicador escolhido (copiado pelo banco de question_indicators)
  dimension: string;
  indicator_id: string;
  prompt: string;
  answer_type_id: string;
  answer_type: AnswerType;
  required: boolean;
  position: number;
  active: boolean;
  reasons: QuestionReason[];
}

// Payload de POST /evaluations (camelCase, como chega do frontend).
export interface SubmitAnswerInput {
  questionId: string;
  optionId: string;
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
  option_id: string;
  detail: string | null;
  reason_ids: string[];
}

// Opção escolhida numa resposta, como vem embutida pela FK option_id. É a
// opção que valia QUANDO a pessoa respondeu — se o admin trocou o tipo da
// pergunta depois, pode não estar mais entre as opções atuais dela.
export interface AnsweredOption {
  id: string;
  value: string;
  label: string;
  score: number;
  negative: boolean;
}

// RF08 — situação do tratamento de uma denúncia pelo admin (sql/014).
export const REPORT_TREATMENT_STATUSES = ['recebida', 'em_apuracao', 'resolvida'] as const;
export type ReportTreatmentStatus = (typeof REPORT_TREATMENT_STATUSES)[number];

export function isTreatmentStatus(value: unknown): value is ReportTreatmentStatus {
  return (
    typeof value === 'string' && (REPORT_TREATMENT_STATUSES as readonly string[]).includes(value)
  );
}
export const REPORT_TREATMENT_LABELS: Record<ReportTreatmentStatus, string> = {
  recebida: 'Recebida',
  em_apuracao: 'Em apuração',
  resolvida: 'Resolvida',
};

// RF08 — gestão da denúncia como chamado (sql/019): prioridade, categoria
// e eventos da linha do tempo.
export const REPORT_PRIORITIES = ['baixa', 'media', 'alta', 'urgente'] as const;
export type ReportPriority = (typeof REPORT_PRIORITIES)[number];
export const REPORT_PRIORITY_LABELS: Record<ReportPriority, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
  urgente: 'Urgente',
};

export const REPORT_CATEGORIES = [
  'higiene',
  'corpo_estranho',
  'qualidade',
  'quantidade',
  'atendimento',
  'estrutura',
  'outro',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  higiene: 'Higiene e limpeza',
  corpo_estranho: 'Corpo estranho na comida',
  qualidade: 'Qualidade da comida',
  quantidade: 'Quantidade / porção',
  atendimento: 'Atendimento',
  estrutura: 'Estrutura e equipamentos',
  outro: 'Outro',
};

export type ReportEventKind = 'situacao' | 'prioridade' | 'categoria' | 'responsavel' | 'anotacao';

// Evento da linha do tempo de uma denúncia (GET /evaluations/:id/report-events).
export interface ReportEvent {
  id: string;
  kind: ReportEventKind;
  from: string | null;
  to: string | null;
  note: string | null;
  actorName: string | null;
  createdAt: string;
}

// Tratamento da denúncia como sai da API (null para quem não é denúncia).
export interface ReportTreatment {
  status: ReportTreatmentStatus;
  // última anotação registrada
  note: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
  // protocolo sequencial (DEN-0001) — null só antes da migration 019
  number: number | null;
  priority: ReportPriority;
  category: ReportCategory | null;
  assignee: { id: string; name: string } | null;
  firstActionAt: string | null;
  resolvedAt: string | null;
  // RF08 — resposta para quem denunciou (sql/025): aparece no acompanhamento
  // pelo código e, com onMural, no mural "você falou, nós fizemos"
  publicResponse: string | null;
  publicResponseAt: string | null;
  // resumo público do que foi relatado (sql/033), escrito pelo painel: é o
  // que o mural mostra no lugar do texto original da denúncia
  publicSummary: string | null;
  onMural: boolean;
}

// GET /evaluations/track/:code — o que quem denunciou vê, sem nada interno
// (anotações, responsável, prioridade). Datas no calendário do RU.
export interface TrackedReport {
  protocol: string | null;
  status: ReportTreatmentStatus;
  category: string | null;
  receivedOn: string;
  resolvedOn: string | null;
  response: { text: string; on: string | null } | null;
  updates: { status: ReportTreatmentStatus; on: string }[];
}

// GET /evaluations/improvements — mural: a categoria, o resumo público do que
// foi relatado (null nas publicações anteriores à sql/033) e a resposta
export interface MuralItem {
  category: string | null;
  summary: string | null;
  response: string;
  resolvedOn: string | null;
}

// Mudanças pedidas em PATCH /evaluations/:id/treatment. Campo ausente =
// não mexer; category/assigneeId null = limpar.
export interface ReportUpdate {
  status?: ReportTreatmentStatus;
  priority?: ReportPriority;
  category?: ReportCategory | null;
  assigneeId?: string | null;
  note?: string | null;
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
  report_number?: number | null;
  report_priority?: ReportPriority | null;
  report_category?: ReportCategory | null;
  report_assignee_id?: string | null;
  report_assignee?: { name: string } | { name: string }[] | null;
  report_first_action_at?: string | null;
  report_resolved_at?: string | null;
  report_public_response?: string | null;
  report_public_response_at?: string | null;
  report_public_summary?: string | null;
  report_on_mural?: boolean | null;
  evaluation_attachments?: { id: string; storage_path: string; content_type: string }[];
  evaluation_answers: {
    question_id: string;
    option_id: string;
    detail: string | null;
    // null se a opção sumiu do banco (não deveria: on delete restrict)
    option: AnsweredOption | null;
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
  | 'report_number'
  | 'report_priority'
  | 'report_category'
  | 'report_assignee_id'
  | 'report_assignee'
  | 'report_first_action_at'
  | 'report_resolved_at'
> & {
  attachments: { id: string; url: string | null; downloadUrl: string | null }[];
  treatment: ReportTreatment | null;
};

export interface QuestionReport {
  id: string;
  code: string;
  dimension: string;
  prompt: string;
  answerTypeName: string;
  // faixa de pontuação do tipo atual da pergunta (como ler a média)
  scale: Scale;
  // opções do tipo atual, na ordem de exibição, mais as de tipos anteriores
  // que ainda apareçam em respostas do período
  options: AnsweredOption[];
  active: boolean;
  answered: number;
  // respostas por opção (chave = id da opção)
  counts: Record<string, number>;
  // média das pontuações: 1–5 numa escala, fração 0–1 num Sim/Não
  average: number | null;
  // a mesma média numa escala única de 0 (tudo Péssimo) a 100 (tudo Ótimo /
  // nenhum problema) — comparável entre dimensões e com a meta
  score: number | null;
  // "satisfeitos": opções não negativas do quarto de cima da faixa do tipo
  // (Ótimo + Bom numa escala 1–5; Sim num Sim/Não)
  positives: number;
  negatives: number;
  // importância: correlação (−1 a 1) entre a resposta desta pergunta e a da
  // experiência geral, na mesma avaliação; null com menos de 10 pares
  importance: number | null;
  reasons: { id: string; label: string; count: number }[];
}

// Resultado de uma pergunta "foco" dentro de um recorte (refeição, dia da
// semana, prato): quantas avaliações o recorte tem, quantas responderam a
// pergunta, a média (na faixa do tipo da pergunta) e as negativas.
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

// Somas e contagens do relatório, por grupo — o que a RPC
// evaluation_report_facts (sql/024) devolve e factsFromRows
// (evaluation-rules.ts) reproduz em JS. finalizeReport divide, arredonda e
// monta o EvaluationReport a partir daqui.
export interface AccumulatorFacts {
  answered: number;
  sum: number;
  negatives: number;
}

export interface SlotFacts {
  date: string;
  meal: Meal;
  evaluations: number;
  indexSum: number;
  indexN: number;
  // pergunta foco dos recortes e pergunta do ranking de pratos
  focus: AccumulatorFacts;
  dish: AccumulatorFacts;
  topReason: { label: string; count: number } | null;
}

export interface QuestionFacts {
  questionId: string;
  // opções escolhidas (a que valia quando a pessoa respondeu), com contagem
  options: (AnsweredOption & { count: number; sum: number })[];
  // motivos da própria pergunta citados em respostas negativas
  reasons: { id: string; count: number }[];
  // pares (score da dimensão, score da experiência geral) e o Pearson bruto
  pairs: number;
  correlation: number | null;
}

export interface ReportFacts {
  total: number;
  withComment: number;
  answersTotal: number;
  withAttachments: number;
  attachments: number;
  sameDay: number;
  indexSum: number;
  indexN: number;
  treatment: {
    reports: number;
    recebida: number;
    em_apuracao: number;
    resolvida: number;
    withAttachments: number;
    resolutionCount: number;
    resolutionDaysSum: number;
    resolvedWithinSla: number;
    open: number;
    openOverSla: number;
    oldestOpenDays: number | null;
  };
  slots: SlotFacts[];
  questions: QuestionFacts[];
  dayQuestions: { date: string; questionId: string; sum: number; n: number }[];
}
