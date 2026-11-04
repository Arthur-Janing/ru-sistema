// Log do painel (RF12 / RNF Segurança) — o que fica em admin_audit_log
// (sql/021 e sql/023) e a aba Logs do super admin mostra. Mesmos códigos no
// frontend (frontend/src/types), que traduz cada um num rótulo.

export const AUDIT_ACTIONS = [
  // usuários (gravadas por auth.service.ts, com detalhes próprios)
  'convite_enviado',
  'convite_cancelado',
  'papel_alterado',
  'abas_alteradas',
  // cardápio
  'cardapio_salvo',
  'cardapio_lote_salvo',
  'cardapio_removido',
  'cardapio_config_alterada',
  // catálogo de pratos (sql/029)
  'prato_criado',
  'prato_alterado',
  // refeições servidas e resto-ingesta (sql/026)
  'producao_registrada',
  // perguntas e motivos
  'pergunta_criada',
  'pergunta_alterada',
  'motivo_criado',
  'motivo_alterado',
  'avaliacao_config_alterada',
  // lista de indicadores das perguntas (sql/028)
  'indicador_criado',
  'indicador_alterado',
  // tipos de resposta (escalas) e opções
  'tipo_resposta_criado',
  'tipo_resposta_alterado',
  'tipo_resposta_removido',
  'opcao_criada',
  'opcao_alterada',
  'opcao_removida',
  // temas dos comentários (sql/027)
  'tema_criado',
  'tema_alterado',
  // avisos (RF15)
  'aviso_enviado',
  'aviso_removido',
  // denúncias (RF08)
  'denuncia_tratada',
  'denuncia_resposta_publica',
  // exportação de dados (RF13) — não muda nada, mas tira dados do sistema
  'avaliacoes_exportadas',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditEntry {
  id: number;
  createdAt: string;
  action: string;
  actorId: string | null;
  // nome atual da conta, ou o gravado na hora se a conta foi apagada
  actorName: string | null;
  targetId: string | null;
  details: Record<string, unknown>;
}

export interface AuditLogFilters {
  // YYYY-MM-DD, no fuso do RU
  from?: string;
  to?: string;
  actions?: AuditAction[];
  actorId?: string;
  // paginação: só entradas com id menor que este (a próxima página)
  before?: number;
  limit: number;
}

export interface AuditLogPage {
  entries: AuditEntry[];
  // id para pedir a próxima página, ou null se acabou
  nextBefore: number | null;
}
