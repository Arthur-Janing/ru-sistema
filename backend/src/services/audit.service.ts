import { supabase } from '../lib/supabase';

// RNF Segurança — trilha das ações que mudam quem acessa o painel (convites e
// papéis), em admin_audit_log (sql/021): quem fez, o quê, com quem e quando.
// Login, logout e troca de senha já ficam no log de auditoria do próprio
// Supabase Auth. Melhor esforço: uma falha ao registrar é logada, mas não
// desfaz a ação que já aconteceu.
export type AuditAction =
  | 'convite_enviado'
  | 'convite_cancelado'
  | 'papel_alterado'
  // abas do painel liberadas para a nutricionista (RF12)
  | 'abas_alteradas';

export async function recordAudit(
  actorId: string,
  action: AuditAction,
  targetId: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  const { error } = await supabase
    .from('admin_audit_log')
    .insert({ actor_id: actorId, action, target_id: targetId, details });

  if (error) console.error(`Erro ao registrar auditoria (${action}):`, error);
}
