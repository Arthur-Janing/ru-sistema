// Log do painel (aba Logs do super admin): rótulo de cada ação, as áreas do
// filtro e um resumo de uma linha a partir do que foi gravado em details
// (ver backend/src/middleware/audit.ts e services/auth.service.ts).
import { formatDatePtBr } from './dates';
import { REPORT_TREATMENT_LABELS } from './evaluation';
import { MEAL_LABELS } from './meals';
import { REPORT_PRIORITY_LABELS } from './reports';
import type {
  AuditAction,
  AuditEntry,
  Meal,
  ReportPriority,
  ReportTreatmentStatus,
} from '../types';

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  convite_enviado: 'Convite enviado',
  convite_cancelado: 'Convite cancelado',
  papel_alterado: 'Papel alterado',
  abas_alteradas: 'Abas liberadas alteradas',
  cardapio_salvo: 'Refeição salva',
  cardapio_lote_salvo: 'Cardápio da semana salvo',
  cardapio_removido: 'Refeição removida',
  cardapio_config_alterada: 'Configurações do cardápio',
  prato_criado: 'Prato cadastrado no catálogo',
  prato_alterado: 'Prato do catálogo alterado',
  producao_registrada: 'Produção e resto registrados',
  pergunta_criada: 'Pergunta criada',
  pergunta_alterada: 'Pergunta alterada',
  motivo_criado: 'Motivo criado',
  motivo_alterado: 'Motivo alterado',
  avaliacao_config_alterada: 'Configurações da avaliação',
  indicador_criado: 'Indicador criado',
  indicador_alterado: 'Indicador alterado',
  tipo_resposta_criado: 'Tipo de resposta criado',
  tipo_resposta_alterado: 'Tipo de resposta alterado',
  tipo_resposta_removido: 'Tipo de resposta removido',
  opcao_criada: 'Opção de resposta criada',
  opcao_alterada: 'Opção de resposta alterada',
  opcao_removida: 'Opção de resposta removida',
  tema_criado: 'Tema de comentário criado',
  tema_alterado: 'Tema de comentário alterado',
  aviso_enviado: 'Aviso enviado',
  aviso_removido: 'Aviso removido',
  denuncia_tratada: 'Denúncia atualizada',
  denuncia_resposta_publica: 'Resposta pública da denúncia',
  avaliacoes_exportadas: 'Avaliações exportadas (CSV)',
};

// Filtro "Área" — as mesmas seções do painel.
export const AUDIT_AREAS: { id: string; label: string; actions: AuditAction[] }[] = [
  {
    id: 'cardapio',
    label: 'Cardápio',
    actions: [
      'cardapio_salvo',
      'cardapio_lote_salvo',
      'cardapio_removido',
      'cardapio_config_alterada',
      'prato_criado',
      'prato_alterado',
      'producao_registrada',
    ],
  },
  {
    id: 'perguntas',
    label: 'Perguntas',
    actions: [
      'pergunta_criada',
      'pergunta_alterada',
      'motivo_criado',
      'motivo_alterado',
      'avaliacao_config_alterada',
      'indicador_criado',
      'indicador_alterado',
      'tipo_resposta_criado',
      'tipo_resposta_alterado',
      'tipo_resposta_removido',
      'opcao_criada',
      'opcao_alterada',
      'opcao_removida',
      'tema_criado',
      'tema_alterado',
    ],
  },
  {
    id: 'denuncias',
    label: 'Denúncias',
    actions: ['denuncia_tratada', 'denuncia_resposta_publica'],
  },
  { id: 'avisos', label: 'Avisos', actions: ['aviso_enviado', 'aviso_removido'] },
  {
    id: 'usuarios',
    label: 'Usuários',
    actions: ['convite_enviado', 'convite_cancelado', 'papel_alterado', 'abas_alteradas'],
  },
  { id: 'exportacoes', label: 'Exportações', actions: ['avaliacoes_exportadas'] },
];

// remoções e o que muda quem acessa o painel ganham destaque na lista
const SENSITIVE: AuditAction[] = [
  'cardapio_removido',
  'tipo_resposta_removido',
  'opcao_removida',
  'aviso_removido',
  'convite_cancelado',
  'papel_alterado',
  'abas_alteradas',
  'avaliacoes_exportadas',
];

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action as AuditAction] ?? action;
}

export function isSensitiveAction(action: string): boolean {
  return SENSITIVE.includes(action as AuditAction);
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  nutricionista: 'Nutricionista',
  usuario: 'Usuário',
};

const TAB_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  historico: 'Histórico',
  denuncias: 'Denúncias',
  perguntas: 'Perguntas',
  cardapio: 'Cardápio',
  avisos: 'Avisos',
};

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isoDate(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function mealOf(body: Record<string, unknown>): string | null {
  const meal = MEAL_LABELS[body.meal as Meal];
  const date = isoDate(body.date);
  if (!meal || !date) return null;
  return `${meal} de ${formatDatePtBr(date).slice(0, 5)}`;
}

function activeChange(body: Record<string, unknown>): string | null {
  if (body.active === false) return 'desativada';
  if (body.active === true) return 'reativada';
  return null;
}

// Resumo de uma linha do que a ação mudou; '' quando não há o que dizer além
// do rótulo (ex.: remoção — o alvo fica em "Ver detalhes").
export function summarizeAudit(entry: AuditEntry): string {
  const d = entry.details ?? {};
  const body = (d.body ?? {}) as Record<string, unknown>;
  const query = (d.query ?? {}) as Record<string, unknown>;
  const parts: (string | null)[] = [];

  switch (entry.action) {
    case 'convite_enviado':
      parts.push(str(d.email), ROLE_LABELS[d.role as string] ?? null);
      break;
    case 'convite_cancelado':
      parts.push(str(d.email));
      break;
    case 'papel_alterado':
      parts.push(d.role ? `para ${ROLE_LABELS[d.role as string] ?? d.role}` : null);
      break;
    case 'abas_alteradas': {
      const tabs = Array.isArray(d.permissions) ? d.permissions : [];
      parts.push(
        tabs.length ? tabs.map((t) => TAB_LABELS[t as string] ?? t).join(', ') : 'nenhuma aba'
      );
      break;
    }
    case 'cardapio_salvo':
      parts.push(mealOf(body), str(body.mainDish));
      break;
    case 'cardapio_lote_salvo': {
      const entries = Array.isArray(body.entries)
        ? (body.entries as Record<string, unknown>[])
        : [];
      const dates = entries
        .map((e) => isoDate(e.date))
        .filter((x): x is string => !!x)
        .sort();
      if (entries.length) {
        parts.push(`${entries.length} ${entries.length === 1 ? 'refeição' : 'refeições'}`);
      }
      if (dates.length) {
        const first = formatDatePtBr(dates[0]).slice(0, 5);
        const last = formatDatePtBr(dates[dates.length - 1]).slice(0, 5);
        parts.push(first === last ? first : `${first} a ${last}`);
      }
      break;
    }
    case 'prato_criado':
    case 'prato_alterado':
      parts.push(
        str(body.name),
        body.active === false ? 'desativado' : body.active === true ? 'reativado' : null
      );
      break;
    case 'producao_registrada': {
      const entries = Array.isArray(body.entries) ? body.entries.length : 0;
      if (entries) parts.push(`${entries} ${entries === 1 ? 'refeição' : 'refeições'}`);
      break;
    }
    case 'pergunta_criada':
    case 'pergunta_alterada':
      parts.push(
        str(body.prompt) ?? str(body.dimension),
        body.indicatorId ? 'indicador trocado' : null,
        activeChange(body)
      );
      break;
    case 'indicador_criado':
    case 'indicador_alterado':
      parts.push(
        str(body.name),
        body.active === false ? 'desativado' : body.active === true ? 'reativado' : null
      );
      break;
    case 'motivo_criado':
    case 'motivo_alterado':
    case 'opcao_criada':
    case 'opcao_alterada':
      parts.push(str(body.label), activeChange(body));
      break;
    case 'tipo_resposta_criado':
    case 'tipo_resposta_alterado':
      parts.push(str(body.name));
      break;
    case 'tema_criado':
    case 'tema_alterado':
      parts.push(
        str(body.label),
        body.active === false ? 'desativado' : body.active === true ? 'reativado' : null,
        Array.isArray(body.keywords) ? `${body.keywords.length} palavras` : null
      );
      break;
    case 'avaliacao_config_alterada':
      if (typeof body.retroDays === 'number') parts.push(`janela de ${body.retroDays} dias`);
      if (typeof body.satisfactionTarget === 'number') {
        parts.push(`meta de ${body.satisfactionTarget}%`);
      }
      break;
    case 'aviso_enviado':
      parts.push(str(body.title));
      break;
    case 'denuncia_resposta_publica':
      parts.push(
        body.response ? 'resposta escrita' : 'resposta apagada',
        body.mural ? 'no mural' : null
      );
      break;
    case 'denuncia_tratada': {
      const status = REPORT_TREATMENT_LABELS[body.status as ReportTreatmentStatus];
      const priority = REPORT_PRIORITY_LABELS[body.priority as ReportPriority];
      parts.push(
        status ? `situação: ${status}` : null,
        priority ? `prioridade: ${priority}` : null,
        body.note ? 'com anotação' : null
      );
      break;
    }
    case 'avaliacoes_exportadas': {
      const from = isoDate(query.from);
      const to = isoDate(query.to);
      parts.push(from && to ? `${formatDatePtBr(from)} a ${formatDatePtBr(to)}` : null);
      break;
    }
  }

  return parts.filter(Boolean).join(' · ');
}
