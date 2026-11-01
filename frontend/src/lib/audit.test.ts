import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '../types';
import { AUDIT_ACTION_LABELS, AUDIT_AREAS, auditActionLabel, summarizeAudit } from './audit';

function entry(action: string, details: Record<string, unknown>): AuditEntry {
  return {
    id: 1,
    createdAt: '2026-10-30T15:00:00Z',
    action,
    actorId: 'u-1',
    actorName: 'Ana',
    targetId: null,
    details,
  };
}

describe('log do painel — rótulos e resumos', () => {
  it('toda ação conhecida está em exatamente uma área do filtro', () => {
    const inAreas = AUDIT_AREAS.flatMap((a) => a.actions).sort();
    expect(inAreas).toEqual(Object.keys(AUDIT_ACTION_LABELS).sort());
  });

  it('ação desconhecida (backend mais novo) aparece pelo código', () => {
    expect(auditActionLabel('algo_novo')).toBe('algo_novo');
    expect(summarizeAudit(entry('algo_novo', { body: { x: 1 } }))).toBe('');
  });

  it.each([
    [
      'cardapio_lote_salvo',
      {
        body: {
          entries: [
            { date: '2026-11-09', meal: 'jantar' },
            { date: '2026-11-03', meal: 'almoco' },
          ],
        },
      },
      '2 refeições · 03/11 a 09/11',
    ],
    ['pergunta_alterada', { body: { active: false } }, 'desativada'],
    ['motivo_criado', { body: { label: 'Fria' } }, 'Fria'],
    ['avaliacao_config_alterada', { body: { retroDays: 5 } }, 'janela de 5 dias'],
    [
      'denuncia_tratada',
      { body: { status: 'resolvida', note: 'Limpeza' } },
      'situação: Resolvida · com anotação',
    ],
    [
      'avaliacoes_exportadas',
      { query: { from: '2026-10-01', to: '2026-10-31' } },
      '01/10/2026 a 31/10/2026',
    ],
    ['abas_alteradas', { permissions: ['cardapio', 'avisos'] }, 'Cardápio, Avisos'],
    ['abas_alteradas', { permissions: [] }, 'nenhuma aba'],
    ['convite_enviado', { email: 'a@b.com', role: 'nutricionista' }, 'a@b.com · Nutricionista'],
    ['cardapio_removido', { params: { id: 'x' } }, ''],
  ])('%s → "%s"', (action, details, expected) => {
    expect(summarizeAudit(entry(action, details))).toBe(expected);
  });

  it('details truncado ou estranho não quebra o resumo', () => {
    expect(summarizeAudit(entry('cardapio_lote_salvo', { truncated: true, size: 70000 }))).toBe('');
    expect(summarizeAudit(entry('cardapio_salvo', { body: { meal: 'x', date: 3 } }))).toBe('');
  });
});
