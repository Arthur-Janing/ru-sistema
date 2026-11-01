import { supabase } from '../lib/supabase';
import { AuditAction, AuditEntry, AuditLogFilters, AuditLogPage } from '../types/audit';
import { addDays } from '../utils/dates';
import { ServiceError } from '../utils/service-error';

// RNF Segurança — trilha de tudo o que é feito no painel, em admin_audit_log
// (sql/021 e sql/023): quem fez, o quê, com quem e quando. Usuários
// (convites, papéis, abas) são gravados aqui por auth.service.ts; o resto
// pelo middleware audit() de cada rota (middleware/audit.ts). Só o super
// admin lê (GET /audit-log). Login, logout e troca de senha não entram.
// Melhor esforço: uma falha ao registrar é logada, mas não desfaz a ação
// que já aconteceu.
export async function recordAudit(
  actorId: string,
  action: AuditAction,
  targetId: string | null,
  details: Record<string, unknown> = {},
  actorName?: string
): Promise<void> {
  // actor_name só vem do middleware audit(); as ações de usuários (auth.service)
  // mostram o nome atual da conta, e nenhuma conta que já agiu no painel é
  // apagada pelo app (só convites pendentes)
  const { error } = await supabase.from('admin_audit_log').insert({
    actor_id: actorId,
    ...(actorName !== undefined && { actor_name: actorName }),
    action,
    target_id: targetId,
    details,
  });

  if (error) console.error(`Erro ao registrar auditoria (${action}):`, error);
}

interface AuditRow {
  id: number;
  created_at: string;
  action: string;
  actor_id: string | null;
  actor_name: string | null;
  target_id: string | null;
  details: Record<string, unknown> | null;
  actor: { name: string } | null;
}

// RF12 — aba Logs: mais recentes primeiro, em páginas (paginação por id, que
// não pula nem repete linha quando entra ação nova entre uma página e outra).
export async function listAuditLog(filters: AuditLogFilters): Promise<AuditLogPage> {
  let query = supabase
    .from('admin_audit_log')
    .select(
      'id, created_at, action, actor_id, actor_name, target_id, details, actor:profiles(name)'
    );

  // dias do calendário do RU (America/Sao_Paulo, -03:00 fixo desde 2019)
  if (filters.from) query = query.gte('created_at', `${filters.from}T00:00:00-03:00`);
  if (filters.to) query = query.lt('created_at', `${addDays(filters.to, 1)}T00:00:00-03:00`);
  if (filters.actions?.length) query = query.in('action', filters.actions);
  if (filters.actorId) query = query.eq('actor_id', filters.actorId);
  if (filters.before) query = query.lt('id', filters.before);

  const { data, error } = await query
    .order('id', { ascending: false })
    // uma a mais só para saber se existe a próxima página
    .limit(filters.limit + 1);

  if (error) {
    console.error('Erro ao listar o log do painel:', error);
    throw new ServiceError(500, 'Não foi possível carregar os logs');
  }

  const rows = (data ?? []) as unknown as AuditRow[];
  const page = rows.slice(0, filters.limit);
  const entries: AuditEntry[] = page.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    action: row.action,
    actorId: row.actor_id,
    actorName: row.actor?.name ?? row.actor_name,
    targetId: row.target_id,
    details: row.details ?? {},
  }));

  return {
    entries,
    nextBefore: rows.length > filters.limit ? page[page.length - 1].id : null,
  };
}
