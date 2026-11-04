import type {
  EvaluationRow,
  Meal,
  ReportCategory,
  ReportPriority,
  ReportTreatment,
  ReportTreatmentStatus,
} from '../types';

// RF08 — gestão das denúncias no estilo CRM (aba Denúncias do painel):
// protocolo, prioridade, categoria, responsável, prazo (SLA) e indicadores.
// Funções puras; o "agora" sempre vem de fora para os testes fixarem a data.

// Prazo de tratamento de uma denúncia — o mesmo do Dashboard (REPORT_SLA_DAYS
// em backend/src/services/evaluation-rules.ts).
export const REPORT_SLA_DAYS = 7;
// "Vence logo": faltam até 2 dias para o prazo
const DUE_SOON_DAYS = 2;
const DAY_MS = 86_400_000;

export const OPEN_STATUSES: ReportTreatmentStatus[] = ['recebida', 'em_apuracao'];

// Da mais grave para a mais leve (ordem dos seletores e da fila).
export const REPORT_PRIORITY_OPTIONS: { value: ReportPriority; label: string }[] = [
  { value: 'urgente', label: 'Urgente' },
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Média' },
  { value: 'baixa', label: 'Baixa' },
];

export const REPORT_PRIORITY_LABELS: Record<ReportPriority, string> = {
  urgente: 'Urgente',
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
};

const PRIORITY_RANK: Record<ReportPriority, number> = { urgente: 3, alta: 2, media: 1, baixa: 0 };

// Mesmos códigos do check em sql/019_report_management.sql.
export const REPORT_CATEGORY_OPTIONS: { value: ReportCategory; label: string }[] = [
  { value: 'higiene', label: 'Higiene e limpeza' },
  { value: 'corpo_estranho', label: 'Corpo estranho na comida' },
  { value: 'qualidade', label: 'Qualidade da comida' },
  { value: 'quantidade', label: 'Quantidade / porção' },
  { value: 'atendimento', label: 'Atendimento' },
  { value: 'estrutura', label: 'Estrutura e equipamentos' },
  { value: 'outro', label: 'Outro' },
];

export const REPORT_CATEGORY_LABELS = Object.fromEntries(
  REPORT_CATEGORY_OPTIONS.map((o) => [o.value, o.label])
) as Record<ReportCategory, string>;

// Tratamento efetivo: linha sem tratamento (não deveria acontecer numa
// denúncia) conta como recebida, prioridade média, sem responsável.
export function treatmentOf(row: EvaluationRow): ReportTreatment {
  return (
    row.treatment ?? {
      status: 'recebida',
      note: null,
      updatedAt: null,
      updatedByName: null,
      number: null,
      priority: 'media',
      category: null,
      assignee: null,
      firstActionAt: null,
      resolvedAt: null,
    }
  );
}

// "DEN-0042"; antes da migration 019 (sem número), um trecho do id.
export function reportProtocol(row: Pick<EvaluationRow, 'id' | 'treatment'>) {
  const number = row.treatment?.number;
  return number ? `DEN-${String(number).padStart(4, '0')}` : `DEN-${row.id.slice(0, 6)}`;
}

export function isOpen(status: ReportTreatmentStatus) {
  return OPEN_STATUSES.includes(status);
}

// Dias inteiros desde a denúncia (0 = chegou há menos de 24 h).
export function ageInDays(createdAt: string, now: Date) {
  return Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / DAY_MS));
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

// meia-noite do dia, no fuso de quem está usando (o do RU)
function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export type SlaState =
  'no_prazo' | 'vence_logo' | 'atrasada' | 'resolvida_no_prazo' | 'resolvida_fora';

export interface SlaInfo {
  state: SlaState;
  // tom do chip: verde / mostarda / vermelho
  tone: 'good' | 'warn' | 'bad';
  label: string;
  dueAt: Date;
}

// Prazo de 7 dias contados de quando a denúncia chegou. Aberta: no prazo,
// vence logo (≤ 2 dias) ou atrasada. Resolvida: dentro ou fora do prazo.
export function slaInfo(row: EvaluationRow, now: Date): SlaInfo {
  const treatment = treatmentOf(row);
  const created = new Date(row.created_at).getTime();
  const dueAt = new Date(created + REPORT_SLA_DAYS * DAY_MS);

  if (!isOpen(treatment.status)) {
    const resolvedAt = treatment.resolvedAt ?? treatment.updatedAt;
    const days = resolvedAt
      ? Math.max(0, (new Date(resolvedAt).getTime() - created) / DAY_MS)
      : null;
    if (days !== null && days > REPORT_SLA_DAYS) {
      return {
        state: 'resolvida_fora',
        tone: 'warn',
        label: `Resolvida em ${plural(Math.ceil(days), 'dia', 'dias')} · fora do prazo`,
        dueAt,
      };
    }
    return {
      state: 'resolvida_no_prazo',
      tone: 'good',
      label:
        days === null
          ? 'Resolvida'
          : days < 1
            ? 'Resolvida no mesmo dia'
            : `Resolvida em ${plural(Math.ceil(days), 'dia', 'dias')}`,
      dueAt,
    };
  }

  // dias de calendário entre hoje e o dia do prazo (o que a tela mostra como
  // "Prazo: 05/10"): contar períodos de 24 h dava um dia a menos que o
  // calendário quando o prazo vence à tarde
  const msLeft = dueAt.getTime() - now.getTime();
  const calendarDays = Math.round((startOfDay(dueAt) - startOfDay(now)) / DAY_MS);
  if (msLeft < 0) {
    const late = -calendarDays;
    return {
      state: 'atrasada',
      tone: 'bad',
      label: late <= 0 ? 'Venceu hoje' : `Atrasada há ${plural(late, 'dia', 'dias')}`,
      dueAt,
    };
  }
  const daysLeft = calendarDays;
  if (daysLeft <= DUE_SOON_DAYS) {
    return {
      state: 'vence_logo',
      tone: 'warn',
      label: daysLeft === 0 ? 'Vence hoje' : `Vence em ${plural(daysLeft, 'dia', 'dias')}`,
      dueAt,
    };
  }
  return {
    state: 'no_prazo',
    tone: 'good',
    label: `${plural(daysLeft, 'dia', 'dias')} de prazo`,
    dueAt,
  };
}

// Fila de trabalho: abertas antes, mais graves antes, e entre iguais a mais
// antiga primeiro; resolvidas por último, a mais recente primeiro.
export function compareReports(a: EvaluationRow, b: EvaluationRow) {
  const ta = treatmentOf(a);
  const tb = treatmentOf(b);
  const openDiff = Number(isOpen(tb.status)) - Number(isOpen(ta.status));
  if (openDiff !== 0) return openDiff;
  if (!isOpen(ta.status)) {
    const ra = ta.resolvedAt ?? ta.updatedAt ?? a.created_at;
    const rb = tb.resolvedAt ?? tb.updatedAt ?? b.created_at;
    return rb.localeCompare(ra);
  }
  const priorityDiff = PRIORITY_RANK[tb.priority] - PRIORITY_RANK[ta.priority];
  if (priorityDiff !== 0) return priorityDiff;
  return a.created_at.localeCompare(b.created_at);
}

// ---------- Triagem rápida ----------

// Palavras do relato que apontam a categoria (começo de palavra, sem acento:
// "suj" pega "sujo" e "sujeira"). Na ordem de gravidade: um "cabelo na
// bandeja suja" é corpo estranho antes de higiene.
const CATEGORY_KEYWORDS: [ReportCategory, string[]][] = [
  [
    'corpo_estranho',
    // sem "pelo": em português também é "por + o" ("pelo atendente")
    [
      'cabelo',
      'inseto',
      'barata',
      'mosca',
      'larva',
      'bicho',
      'plastic',
      'pedra',
      'grampo',
      'unha',
      'vidro',
    ],
  ],
  [
    'qualidade',
    [
      'crua',
      'cru',
      'estragad',
      'azed',
      'podre',
      'vencid',
      'mal passad',
      'cheiro ruim',
      'gosto ruim',
      'passou do ponto',
    ],
  ],
  [
    'higiene',
    ['suj', 'limpeza', 'higien', 'bandeja', 'talher', 'copo', 'prato sujo', 'mofo', 'lixo'],
  ],
  ['quantidade', ['porcao', 'pouca', 'pouco', 'acabou', 'faltou', 'repetir']],
  ['atendimento', ['atendente', 'atendimento', 'grosse', 'mal educad', 'funcionari', 'ignorou']],
  [
    'estrutura',
    [
      'piso',
      'molhad',
      'escorreg',
      'goteira',
      'quebrad',
      'cadeira',
      'mesa',
      'ar condicionado',
      'ventilador',
      'banheiro',
    ],
  ],
];

function startsWord(text: string, keyword: string) {
  return ` ${text}`.includes(` ${keyword}`);
}

/**
 * Categoria sugerida pelo texto da denúncia (regras locais, como os temas
 * dos comentários) — a triagem fica em um clique. null quando nada bate.
 */
export function suggestCategory(text: string | null | undefined): ReportCategory | null {
  if (!text) return null;
  const normalized = normalize(text).replace(/[^a-z0-9]+/g, ' ');
  for (const [category, keywords] of CATEGORY_KEYWORDS) {
    if (keywords.some((k) => startsWord(normalized, k))) return category;
  }
  return null;
}

// Texto de partida para a resposta pública, pela categoria: quem trata só
// ajusta ao que foi feito. Sem nomes nem detalhes internos.
const PUBLIC_RESPONSE_TEMPLATES: Record<ReportCategory | 'geral', string> = {
  corpo_estranho:
    'Obrigado por avisar. A equipe da cozinha foi orientada e reforçamos o uso de touca e a conferência dos alimentos antes de servir.',
  qualidade:
    'Obrigado por avisar. Repassamos o problema à nutricionista e à cozinha, que revisaram o preparo desse prato.',
  higiene:
    'Obrigado por avisar. Reforçamos a limpeza e a higienização de bandejas, talheres e mesas no RU.',
  quantidade:
    'Obrigado por avisar. Revisamos a quantidade preparada e a reposição do buffet para não faltar até o fim do horário.',
  atendimento: 'Obrigado por avisar. A equipe de atendimento foi orientada sobre o ocorrido.',
  estrutura: 'Obrigado por avisar. O problema foi encaminhado para a manutenção do campus.',
  outro: 'Obrigado por avisar. Sua denúncia foi analisada e a equipe do RU tomou as providências.',
  geral: 'Obrigado por avisar. Sua denúncia foi analisada e a equipe do RU tomou as providências.',
};

export function suggestedPublicResponse(category: ReportCategory | null) {
  return PUBLIC_RESPONSE_TEMPLATES[category ?? 'geral'];
}

// ---------- Filtros ----------

export interface ReportFilters {
  search: string;
  priority: 'todas' | ReportPriority;
  // 'sem' = sem categoria definida (triagem pendente)
  category: 'todas' | 'sem' | ReportCategory;
  // 'meus' = atribuídas a quem está logado; 'sem' = ninguém responsável
  assignee: 'todos' | 'meus' | 'sem' | string;
  meal: 'todas' | Meal;
  onlyOverdue: boolean;
}

export const DEFAULT_REPORT_FILTERS: ReportFilters = {
  search: '',
  priority: 'todas',
  category: 'todas',
  assignee: 'todos',
  meal: 'todas',
  onlyOverdue: false,
};

export function hasActiveFilters(filters: ReportFilters) {
  return (Object.keys(DEFAULT_REPORT_FILTERS) as (keyof ReportFilters)[]).some(
    (key) => filters[key] !== DEFAULT_REPORT_FILTERS[key]
  );
}

// sem acento e minúsculo: "higiênico" acha "higienico"
function normalize(text: string) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function matchesReportFilters(
  row: EvaluationRow,
  filters: ReportFilters,
  me: string | null,
  now: Date
) {
  const t = treatmentOf(row);
  if (filters.priority !== 'todas' && t.priority !== filters.priority) return false;
  if (filters.category === 'sem' && t.category !== null) return false;
  if (
    filters.category !== 'todas' &&
    filters.category !== 'sem' &&
    t.category !== filters.category
  ) {
    return false;
  }
  if (filters.assignee === 'meus' && (!me || t.assignee?.id !== me)) return false;
  if (filters.assignee === 'sem' && t.assignee !== null) return false;
  if (!['todos', 'meus', 'sem'].includes(filters.assignee) && t.assignee?.id !== filters.assignee) {
    return false;
  }
  if (filters.meal !== 'todas' && row.meal !== filters.meal) return false;
  if (filters.onlyOverdue && slaInfo(row, now).state !== 'atrasada') return false;

  const query = normalize(filters.search.trim());
  if (query) {
    const haystack = normalize(
      [reportProtocol(row), row.comment ?? '', t.note ?? '', t.assignee?.name ?? ''].join(' ')
    );
    // "42" também acha DEN-0042
    const digits = query.replace(/^den-?0*/, '');
    const byNumber = /^\d+$/.test(digits) && t.number !== null && String(t.number) === digits;
    if (!haystack.includes(query) && !byNumber) return false;
  }
  return true;
}

// ---------- Indicadores ----------

export interface ReportKpis {
  total: number;
  open: number;
  // recebidas sem nenhuma ação de um admin ainda
  untouched: number;
  inProgress: number;
  overdue: number;
  // abertas com prioridade alta ou urgente
  critical: number;
  unassigned: number;
  resolved: number;
  resolvedOnTime: number;
  avgResolutionDays: number | null;
  // horas até a 1ª ação de um admin (das que já tiveram)
  avgFirstResponseHours: number | null;
}

export function computeReportKpis(rows: EvaluationRow[], now: Date): ReportKpis {
  const kpis: ReportKpis = {
    total: rows.length,
    open: 0,
    untouched: 0,
    inProgress: 0,
    overdue: 0,
    critical: 0,
    unassigned: 0,
    resolved: 0,
    resolvedOnTime: 0,
    avgResolutionDays: null,
    avgFirstResponseHours: null,
  };
  let resolutionSum = 0;
  let resolutionN = 0;
  let responseSum = 0;
  let responseN = 0;

  for (const row of rows) {
    const t = treatmentOf(row);
    const created = new Date(row.created_at).getTime();
    if (t.firstActionAt) {
      const hours = (new Date(t.firstActionAt).getTime() - created) / 3_600_000;
      if (Number.isFinite(hours) && hours >= 0) {
        responseSum += hours;
        responseN += 1;
      }
    }

    if (isOpen(t.status)) {
      kpis.open += 1;
      if (t.status === 'em_apuracao') kpis.inProgress += 1;
      else if (!t.firstActionAt && !t.updatedAt) kpis.untouched += 1;
      if (slaInfo(row, now).state === 'atrasada') kpis.overdue += 1;
      if (t.priority === 'alta' || t.priority === 'urgente') kpis.critical += 1;
      if (!t.assignee) kpis.unassigned += 1;
    } else {
      kpis.resolved += 1;
      const sla = slaInfo(row, now);
      if (sla.state === 'resolvida_no_prazo') kpis.resolvedOnTime += 1;
      const resolvedAt = t.resolvedAt ?? t.updatedAt;
      if (resolvedAt) {
        const days = (new Date(resolvedAt).getTime() - created) / DAY_MS;
        if (Number.isFinite(days) && days >= 0) {
          resolutionSum += days;
          resolutionN += 1;
        }
      }
    }
  }

  if (resolutionN > 0) kpis.avgResolutionDays = Math.round((resolutionSum / resolutionN) * 10) / 10;
  if (responseN > 0) kpis.avgFirstResponseHours = Math.round((responseSum / responseN) * 10) / 10;
  return kpis;
}

// "2,5 dias" / "18 h" — tempos médios legíveis.
export function formatDays(days: number | null) {
  if (days === null) return '—';
  return `${String(days).replace('.', ',')} ${days === 1 ? 'dia' : 'dias'}`;
}

export function formatHours(hours: number | null) {
  if (hours === null) return '—';
  if (hours < 1) return 'menos de 1 h';
  if (hours < 48) return `${Math.round(hours)} h`;
  return formatDays(Math.round((hours / 24) * 10) / 10);
}
