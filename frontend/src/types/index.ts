// Ordem do dia e rótulos em lib/meals.ts
export type Meal = 'cafe' | 'almoco' | 'jantar';

export type Role = 'admin' | 'usuario';

// Espelha a tabela profiles / resposta de GET /auth/me
export interface Profile {
  id: string;
  email?: string;
  name: string;
  role: Role;
}

// Informação nutricional opcional (coluna jsonb nutrition_info) — mesma forma
// validada no backend (utils/validation.ts, isValidNutritionInfo).
export interface NutritionInfo {
  calorias?: number; // kcal
  proteinas?: number; // g
  carboidratos?: number; // g
  gorduras?: number; // g
  alergenos?: string[];
}

// "Contém lácteos / glúten" por item e "adição intencional de origem animal"
// na guarnição — como o quadro do RU declara (backend/src/types/menu.ts).
export interface DishFlags {
  lactose: boolean;
  gluten: boolean;
}

export interface GarnishFlags extends DishFlags {
  animal_origin: boolean;
}

export interface MenuItemFlags {
  main_dish?: DishFlags;
  garnish?: GarnishFlags;
}

// GET/PUT /menu/settings — itens servidos todo dia (padrão; cada refeição pode
// trocar a lista em fixed_items), nutricionista (CRN) e aviso
export interface MenuSettings {
  fixedItems: string[];
  nutritionist: string;
  notice: string;
}

// Espelha a tabela menu_entries (backend/sql) — o backend devolve as linhas
// do Supabase como estão no banco, em snake_case.
export interface MenuEntry {
  id: string;
  date: string; // YYYY-MM-DD
  meal: Meal;
  main_dish: string; // "carne" do quadro
  sides: string | null; // outros acompanhamentos (texto livre)
  garnish: string | null; // guarnição
  salads: string | null; // saladas ("2 opções" ou a lista)
  dessert: string | null;
  item_flags: MenuItemFlags | null;
  fixed_items: string[] | null; // itens fixos só desta refeição; null = padrão
  nutrition_info: NutritionInfo | null;
  created_by_id: string | null;
  created_at?: string;
  updated_at: string;
}

// Resposta de GET /auth/users (RF12 — gerenciamento de usuários)
export interface AdminUser {
  id: string;
  email?: string;
  name: string;
  role: Role;
}

// ---------- Avaliação por dimensões (backend/src/types/evaluation.ts) ----------

export type QuestionKind = 'escala' | 'sim_nao';
export type CommentKind = 'comentario' | 'denuncia';
export type ScaleValue = 'otimo' | 'bom' | 'regular' | 'ruim' | 'pessimo';
export type YesNoValue = 'sim' | 'nao';
export type AnswerValue = ScaleValue | YesNoValue;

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

// Resposta de GET /evaluations/form
export interface EvaluationForm {
  questions: Question[];
  retroDays: number;
  today: string; // YYYY-MM-DD no fuso do RU
}

// RF08 — situação do tratamento de uma denúncia pelo admin
export type ReportTreatmentStatus = 'recebida' | 'em_apuracao' | 'resolvida';

export interface ReportTreatment {
  status: ReportTreatmentStatus;
  note: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
}

// Linha de GET /evaluations (histórico)
export interface EvaluationRow {
  id: string;
  meal_date: string;
  meal: Meal;
  comment: string | null;
  comment_kind: CommentKind | null;
  created_at: string;
  // tratamento da denúncia (null quando não é denúncia)
  treatment: ReportTreatment | null;
  // imagens anexadas: url (exibição) e downloadUrl (força o download),
  // ambas assinadas e temporárias — null se indisponível
  attachments: { id: string; url: string | null; downloadUrl: string | null }[];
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
  // só com commentKind = 'denuncia'
  treatmentStatus?: ReportTreatmentStatus;
}

export interface QuestionReport {
  id: string;
  code: string;
  dimension: string;
  prompt: string;
  kind: QuestionKind;
  active: boolean;
  answered: number;
  counts: Partial<Record<AnswerValue, number>>;
  average: number | null; // escala: 1–5; sim_nao: fração 0–1 de respostas não negativas
  score: number | null; // a mesma média de 0 a 100, comparável entre dimensões e com a meta
  positives: number; // Ótimo + Bom (escala) ou resposta não negativa (sim_nao)
  negatives: number;
  // correlação (−1 a 1) com a experiência geral na mesma avaliação; null com
  // menos de 10 pares ou sem variação
  importance: number | null;
  reasons: { id: string; label: string; count: number }[];
}

// Resultado da pergunta "foco" num recorte (refeição, dia da semana, prato)
export interface BreakdownStats {
  evaluations: number;
  answered: number;
  average: number | null; // escala: 1–5; sim_nao: fração 0–1
  negatives: number;
  index: number | null; // índice de satisfação (0–100) das avaliações do recorte
}

// Refeição (data + tipo) com índice baixo no período
export interface MealSlotReport {
  date: string;
  meal: Meal;
  evaluations: number;
  index: number | null;
  topReason: { label: string; count: number } | null;
  mainDish: string | null;
}

export interface DishReport extends BreakdownStats {
  mainDish: string;
  servings: number; // vezes que entrou no cardápio no período
}

// Resposta de GET /evaluations/report
export interface EvaluationReport {
  filters: EvaluationFilters;
  totalEvaluations: number;
  withComment: number;
  reports: number;
  reportsOpen: number; // denúncias ainda não resolvidas
  questions: QuestionReport[];
  // índice de satisfação do período (0–100) e a meta definida pelo admin
  index: { score: number | null; target: number; sampleSize: number };
  daily: {
    date: string;
    evaluations: number;
    index: number | null;
    averages: Record<string, number>;
  }[];
  weekly: {
    weekStart: string; // segunda-feira
    evaluations: number;
    index: number | null;
    averages: Record<string, number>;
  }[];
  criticalMeals: MealSlotReport[];
  // pergunta dos recortes: a do filtro de indicador, senão a experiência geral
  focusQuestionId: string | null;
  byMeal: ({ meal: Meal } & BreakdownStats)[];
  // 0 = domingo … 6 = sábado
  byWeekday: ({ weekday: number; meals: Partial<Record<Meal, BreakdownStats>> } & BreakdownStats)[];
  // ranking dos pratos pela pergunta "comida" (ou a do filtro de indicador)
  dishes: { questionId: string | null; items: DishReport[] };
  treatment: {
    recebida: number;
    em_apuracao: number;
    resolvida: number;
    averageResolutionDays: number | null;
    resolvedWithin7Days: number;
    openOver7Days: number;
    oldestOpenDays: number | null;
    withAttachments: number;
  };
  participation: {
    withAttachments: number;
    attachments: number;
    sameDay: number;
    answersPerEvaluation: number | null;
  };
}

// ---------- Notificações (RF15 — backend/src/types/notification.ts) ----------

export type NotificationPriority = 'normal' | 'importante';
// aba do app aberta ao tocar no aviso
export type NotificationAction = 'cardapio' | 'avaliar';

// Resposta de GET /notifications (central de avisos, pública). "AppNotification"
// para não colidir com a Notification do DOM.
export interface AppNotification {
  id: string;
  title: string;
  body: string;
  priority: NotificationPriority;
  action: NotificationAction | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface AdminNotification extends AppNotification {
  createdByName: string | null;
  pushSent: number;
  pushFailed: number;
}

// Resposta de GET /notifications/admin
export interface AdminNotificationsResponse {
  notifications: AdminNotification[];
  push: { enabled: boolean; subscribers: number };
}
