// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import type { AuditEntry } from '../../types';
import { AdminAuditLog } from './AdminAuditLog';

// RF12 / RNF Segurança — aba Logs do super admin.

const get = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

const USERS = [
  { id: 'u-ana', name: 'Ana', role: 'admin', invitePending: false, permissions: [] },
  { id: 'u-bia', name: 'Bia', role: 'nutricionista', invitePending: false, permissions: [] },
  { id: 'u-cid', name: 'Cid', role: 'usuario', invitePending: false, permissions: [] },
];

function entry(overrides: Partial<AuditEntry>): AuditEntry {
  return {
    id: 1,
    createdAt: '2026-10-30T15:04:05Z',
    action: 'cardapio_salvo',
    actorId: 'u-ana',
    actorName: 'Ana',
    targetId: null,
    details: {},
    ...overrides,
  };
}

function respond(pages: { entries: AuditEntry[]; nextBefore: number | null }[]) {
  const queue = [...pages];
  get.mockImplementation((path: string) =>
    path === '/auth/users'
      ? Promise.resolve(USERS)
      : Promise.resolve(queue.shift() ?? { entries: [], nextBefore: null })
  );
}

const logCalls = () =>
  get.mock.calls.map(([p]) => p as string).filter((p) => p.startsWith('/audit-log'));

describe('AdminAuditLog', () => {
  // com chaves: função devolvida pelo beforeEach vira teardown, e o vitest
  // chamaria o próprio mock depois do teste
  beforeEach(() => {
    get.mockReset();
  });
  afterEach(cleanup);

  it('lista quem fez o quê, com resumo e rótulo da ação', async () => {
    respond([
      {
        entries: [
          entry({
            id: 3,
            action: 'cardapio_salvo',
            details: { body: { date: '2026-11-03', meal: 'almoco', mainDish: 'Feijoada' } },
          }),
          entry({
            id: 2,
            action: 'papel_alterado',
            actorName: null,
            targetId: 'u-bia',
            details: { role: 'admin' },
          }),
        ],
        nextBefore: null,
      },
    ]);
    render(<AdminAuditLog />);

    expect(await screen.findByText('Refeição salva')).toBeTruthy();
    expect(screen.getByText('Almoço de 03/11 · Feijoada')).toBeTruthy();
    expect(screen.getByText('Papel alterado')).toBeTruthy();
    // alvo pelo nome da conta, não pelo id
    expect(await screen.findByText('Bia · para Administrador')).toBeTruthy();
    expect(screen.getByText('Conta removida')).toBeTruthy();
    expect(screen.queryByText('Carregar mais')).toBeNull();
  });

  it('pede os últimos 30 dias por padrão e filtra por área e pessoa', async () => {
    const user = userEvent.setup();
    respond([]);
    render(<AdminAuditLog />);

    await waitFor(() => expect(logCalls()).toHaveLength(1));
    const first = new URLSearchParams(logCalls()[0].split('?')[1]);
    expect(first.get('limit')).toBe('50');
    expect(first.get('actions')).toBeNull();
    const days = (Date.parse(first.get('to')!) - Date.parse(first.get('from')!)) / 86_400_000;
    expect(days).toBe(29);

    await user.selectOptions(screen.getByLabelText('Área'), 'avisos');
    await waitFor(() => expect(logCalls()).toHaveLength(2));
    expect(logCalls()[1]).toContain('actions=aviso_enviado%2Caviso_removido');

    // só quem tem acesso ao painel aparece como pessoa
    await waitFor(() =>
      expect(
        Array.from(
          (screen.getByLabelText('Pessoa') as HTMLSelectElement).options,
          (o) => o.textContent
        )
      ).toEqual(['Todas', 'Ana', 'Bia'])
    );

    await user.selectOptions(screen.getByLabelText('Pessoa'), 'u-bia');
    await waitFor(() => expect(logCalls()).toHaveLength(3));
    expect(logCalls()[2]).toContain('actorId=u-bia');
  });

  it('carrega a próxima página a partir do último id', async () => {
    const user = userEvent.setup();
    respond([
      { entries: [entry({ id: 9 })], nextBefore: 9 },
      { entries: [entry({ id: 4, action: 'aviso_removido' })], nextBefore: null },
    ]);
    render(<AdminAuditLog />);

    await user.click(await screen.findByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Aviso removido')).toBeTruthy();
    expect(logCalls()[1]).toContain('before=9');
    expect(screen.getByText('Refeição salva')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });

  it('mostra o erro da API (ex.: 403 de quem não é super admin)', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/auth/users') return USERS;
      throw new ApiError('Acesso restrito ao super admin', 403);
    });
    render(<AdminAuditLog />);

    expect(await screen.findByText('Acesso restrito ao super admin')).toBeTruthy();
    expect(screen.queryByText(/Nenhuma ação registrada/)).toBeNull();
  });

  it('sem nada no período, diz isso', async () => {
    respond([{ entries: [], nextBefore: null }]);
    render(<AdminAuditLog />);
    expect(await screen.findByText('Nenhuma ação registrada com esses filtros.')).toBeTruthy();
  });
});
