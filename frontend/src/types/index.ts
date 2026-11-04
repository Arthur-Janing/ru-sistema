// Ordem do dia e rótulos em lib/meals.ts
export type Meal = 'cafe' | 'almoco' | 'jantar';

export type Role = 'admin' | 'nutricionista' | 'usuario';

// Abas do painel que o admin pode liberar para a nutricionista (RF12) —
// mesmos códigos do backend (types/profile.ts). Usuários nunca é liberável.
export type AdminPermission =
  'dashboard' | 'historico' | 'denuncias' | 'perguntas' | 'cardapio' | 'avisos';

// Espelha a tabela profiles / resposta de GET /auth/me
export interface Profile {
  id: string;
  email?: string;
  name: string;
  role: Role;
  // abas efetivas: admin = todas, nutricionista = as liberadas, usuario = nenhuma
  permissions: AdminPermission[];
  // admin que também vê a aba Logs (sql/023 — só muda por SQL)
  isSuperAdmin?: boolean;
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

// RF01/RF02 — catálogo de pratos (backend/sql/029, GET /dishes): a lista em
// que quem preenche o cardápio escolhe o prato, nas seções do quadro do RU.
export type DishCategory = 'fixo' | 'carne' | 'guarnicao' | 'salada' | 'sobremesa';

export interface Dish {
  id: string;
  category: DishCategory;
  name: string;
  lactose: boolean;
  gluten: boolean;
  animal_origin: boolean;
  active: boolean;
  updated_at: string;
  // vezes que saiu no cardápio (backend/sql/030); só vem em GET /dishes
  uses?: number;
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
  // convidado que ainda não abriu o link do e-mail (sem senha, não entra)
  invitePending: boolean;
  permissions: AdminPermission[];
  // super admin: o papel não muda pelo painel (sql/023)
  isSuperAdmin?: boolean;
}

// ---------- Log do painel (backend/src/types/audit.ts) ----------

// Rótulos e áreas em lib/audit.ts
export type AuditAction =
  | 'convite_enviado'
  | 'convite_cancelado'
  | 'papel_alterado'
  | 'abas_alteradas'
  | 'cardapio_salvo'
  | 'cardapio_lote_salvo'
  | 'cardapio_removido'
  | 'cardapio_config_alterada'
  | 'prato_criado'
  | 'prato_alterado'
  | 'producao_registrada'
  | 'pergunta_criada'
  | 'pergunta_alterada'
  | 'motivo_criado'
  | 'motivo_alterado'
  | 'avaliacao_config_alterada'
  | 'tipo_resposta_criado'
  | 'tipo_resposta_alterado'
  | 'tipo_resposta_removido'
  | 'opcao_criada'
  | 'opcao_alterada'
  | 'opcao_removida'
  | 'indicador_criado'
  | 'indicador_alterado'
  | 'tema_criado'
  | 'tema_alterado'
  | 'aviso_enviado'
  | 'aviso_removido'
  | 'denuncia_tratada'
  | 'denuncia_resposta_publica'
  | 'avaliacoes_exportadas';

// Uma linha de GET /audit-log
export interface AuditEntry {
  id: number;
  createdAt: string;
  // string: uma ação gravada por uma versão mais nova do backend ainda
  // aparece, só sem rótulo
  action: AuditAction | string;
  actorId: string | null;
  actorName: string | null;
  targetId: string | null;
  // o que foi enviado: params da URL, body (o que mudou), query (filtros da
  // exportação) e createdId — ou, nas ações de usuários, e-mail/papel/abas
  details: Record<string, unknown>;
}

export interface AuditLogPage {
  entries: AuditEntry[];
  // id para pedir a próxima página (?before=), ou null se acabou
  nextBefore: number | null;
}

// ---------- Avaliação por dimensões (backend/src/types/evaluation.ts) ----------

export type CommentKind = 'comentario' | 'denuncia';

// Opção de um tipo de resposta (sql/018): rótulo do botão, pontuação usada
// nas médias e se "indica problema" (abre os motivos, conta como negativa).
export interface AnswerOption {
  id: string;
  answer_type_id: string;
  value: string; // código estável gerado do rótulo
  label: string;
  score: number;
  negative: boolean;
  position: number;
  active: boolean;
}

// Tipo de resposta (escala) editável pelo admin: Ótimo…Péssimo, Sim/Não,
// Nota de 1 a 5... As opções vêm na ordem de exibição.
export interface AnswerType {
  id: string;
  code: string;
  name: string;
  position: number;
  options: AnswerOption[];
}

// Faixa de pontuação de um tipo (menor e maior score). Faixa de até 1 ponto
// (Sim/Não) é lida como "% sem problema"; maior, como média ("4,2 de 5").
export interface Scale {
  min: number;
  max: number;
}

// Opção escolhida numa resposta gravada — a que valia quando a pessoa
// respondeu, mesmo que o admin tenha trocado o tipo da pergunta depois.
export interface AnsweredOption {
  id: string;
  value: string;
  label: string;
  score: number;
  negative: boolean;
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

// Resposta de GET /evaluations/form
export interface EvaluationForm {
  questions: Question[];
  retroDays: number;
  today: string; // YYYY-MM-DD no fuso do RU
}

// RF08 — situação do tratamento de uma denúncia pelo admin
export type ReportTreatmentStatus = 'recebida' | 'em_apuracao' | 'resolvida';

// RF08 — gestão da denúncia como chamado (sql/019)
export type ReportPriority = 'baixa' | 'media' | 'alta' | 'urgente';
export type ReportCategory =
  'higiene' | 'corpo_estranho' | 'qualidade' | 'quantidade' | 'atendimento' | 'estrutura' | 'outro';

export interface ReportTreatment {
  status: ReportTreatmentStatus;
  // última anotação registrada
  note: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
  // protocolo sequencial (DEN-0042); null só antes da migration 019
  number: number | null;
  priority: ReportPriority;
  category: ReportCategory | null;
  assignee: { id: string; name: string } | null;
  firstActionAt: string | null;
  resolvedAt: string | null;
  // RF08 — resposta pública (sql/025): quem denunciou vê pelo código e, com
  // onMural, vai para o mural do app
  publicResponse?: string | null;
  publicResponseAt?: string | null;
  onMural?: boolean;
}

// GET /evaluations/track/:code — o que quem denunciou vê (nada interno)
export interface TrackedReport {
  protocol: string | null;
  status: ReportTreatmentStatus;
  category: string | null;
  receivedOn: string;
  resolvedOn: string | null;
  response: { text: string; on: string | null } | null;
  updates: { status: ReportTreatmentStatus; on: string }[];
}

// GET /evaluations/improvements — mural "você falou, nós fizemos"
export interface MuralItem {
  category: string | null;
  response: string;
  resolvedOn: string | null;
}

// Resposta de POST /evaluations: denúncia ganha o código de acompanhamento
// (null se não deu para gravar; ausente quando não é denúncia)
export interface EvaluationCreated {
  id: string;
  trackingCode?: string | null;
}

// Corpo de PATCH /evaluations/:id/treatment: ausente = não mexer, null = limpar
export interface ReportUpdate {
  status?: ReportTreatmentStatus;
  priority?: ReportPriority;
  category?: ReportCategory | null;
  assigneeId?: string | null;
  note?: string;
}

// Evento da linha do tempo (GET /evaluations/:id/report-events). Em
// "responsavel", from/to são nomes; nos demais, códigos.
export interface ReportEvent {
  id: string;
  kind: 'situacao' | 'prioridade' | 'categoria' | 'responsavel' | 'anotacao';
  from: string | null;
  to: string | null;
  note: string | null;
  actorName: string | null;
  createdAt: string;
}

// Linha de GET /evaluations (histórico)
// GET /evaluations: truncated = o período passou do teto de linhas e a lista
// traz só as mais recentes (o painel avisa)
export interface EvaluationListResponse {
  items: EvaluationRow[];
  truncated: boolean;
}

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
    option_id: string;
    detail: string | null;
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
  // só com commentKind = 'denuncia'
  treatmentStatus?: ReportTreatmentStatus;
}

export interface QuestionReport {
  id: string;
  code: string;
  dimension: string;
  prompt: string;
  answerTypeName: string;
  scale: Scale; // faixa do tipo atual da pergunta (como ler a média)
  // opções do tipo atual, na ordem, mais as de tipos anteriores com resposta no período
  options: AnsweredOption[];
  active: boolean;
  answered: number;
  counts: Record<string, number>; // respostas por id de opção
  average: number | null; // média das pontuações (1–5 numa escala, 0–1 num Sim/Não)
  score: number | null; // a mesma média de 0 a 100, comparável entre dimensões e com a meta
  positives: number; // "satisfeitos": opções não negativas do quarto de cima da faixa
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
  average: number | null; // na faixa (scale) da pergunta foco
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
  // refeições servidas e resto-ingesta (sql/026); null sem registro no período
  production?: ProductionReport | null;
}

// ---------- Temas dos comentários (backend/src/types/themes.ts) ----------

export interface CommentTheme {
  id: string;
  label: string;
  keywords: string[];
  position: number;
  active: boolean;
}

export interface ThemeReport {
  from: string;
  to: string;
  previous: { from: string; to: string };
  comments: number;
  classified: number;
  // comentários de avaliações com algum problema (resposta negativa ou denúncia)
  withProblem: number;
  themes: {
    id: string;
    label: string;
    count: number;
    previous: number;
    withProblem: number;
    // trechos só para quem pode ler comentários (aba Histórico)
    examples: string[];
  }[];
  truncated: boolean;
}

// ---------- Produção e resto-ingesta (backend/src/types/production.ts) ----------

export interface MealProduction {
  date: string;
  meal: Meal;
  servedCount: number | null;
  distributedKg: number | null;
  leftoverKg: number | null;
  surplusKg: number | null;
}

export interface ProductionReport {
  slots: number;
  served: number;
  participation: { evaluations: number; served: number; rate: number | null } | null;
  rest: {
    distributedKg: number;
    leftoverKg: number;
    index: number | null;
    perCapitaG: number | null;
  } | null;
  surplus: { kg: number; perCapitaG: number | null } | null;
  byMeal: {
    meal: Meal;
    served: number;
    participationRate: number | null;
    restIndex: number | null;
  }[];
  dishes: {
    mainDish: string;
    slots: number;
    restIndex: number | null;
    leftoverPerCapitaG: number | null;
    average: number | null;
    answered: number;
    negatives: number;
  }[];
  // referência do índice de resto-ingesta (%)
  restLimit: number;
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
