// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminPermission, Profile } from '../../types';
import { AdminPage } from './index';

// RF12 — o painel mostra só as abas liberadas: admin vê todas, a
// nutricionista só as marcadas pelo admin (nunca Usuários).

const get = vi.fn();
let currentUser: Profile | null = null;

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: currentUser, loading: false, logout: vi.fn() }),
}));
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));
// as abas em si têm testes próprios; aqui só importa qual aparece
vi.mock('./AdminDashboard', () => ({ AdminDashboard: () => <p>conteúdo dashboard</p> }));
vi.mock('./AdminMenuManager', () => ({ AdminMenuManager: () => <p>conteúdo cardápio</p> }));
vi.mock('./AdminNotifications', () => ({ AdminNotifications: () => <p>conteúdo avisos</p> }));
vi.mock('./AdminUsers', () => ({ AdminUsers: () => <p>conteúdo usuários</p> }));
vi.mock('./AdminAuditLog', () => ({ AdminAuditLog: () => <p>conteúdo logs</p> }));
vi.mock('./AdminMonthlyReport', () => ({
  AdminMonthlyReport: () => <p>conteúdo relatório mensal</p>,
}));

const ALL: AdminPermission[] = [
  'dashboard',
  'historico',
  'denuncias',
  'perguntas',
  'cardapio',
  'avisos',
];

function as(role: Profile['role'], permissions: AdminPermission[], isSuperAdmin = false) {
  currentUser = { id: 'u-1', name: 'Ana', role, permissions, isSuperAdmin };
}

function tabNames() {
  const buttons = screen
    .getByRole('group', { name: 'Seções do painel' })
    .querySelectorAll('button');
  return Array.from(buttons, (b) => b.textContent?.trim());
}

describe('AdminPage — abas por papel', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it('admin vê todas as abas, inclusive Usuários', () => {
    as('admin', ALL);
    render(<AdminPage />);

    expect(tabNames()).toEqual([
      'Dashboard',
      'Relatório mensal',
      'Histórico',
      'Denúncias',
      'Perguntas',
      'Cardápio',
      'Avisos',
      'Usuários',
    ]);
  });

  it('admin comum não vê a aba Logs', () => {
    as('admin', ALL);
    render(<AdminPage />);
    expect(tabNames()).not.toContain('Logs');
  });

  it('super admin vê também a aba Logs', async () => {
    as('admin', ALL, true);
    render(<AdminPage />);

    expect(tabNames()).toContain('Logs');
    expect(screen.getByText('Super admin')).toBeTruthy();
    screen.getByRole('button', { name: /Logs/ }).click();
    expect(await screen.findByText('conteúdo logs')).toBeTruthy();
  });

  it('marcação de super admin sem papel admin não mostra Logs', () => {
    as('nutricionista', ['cardapio'], true);
    render(<AdminPage />);
    expect(tabNames()).toEqual(['Cardápio']);
  });

  it('nutricionista vê só as abas liberadas e abre na primeira', () => {
    as('nutricionista', ['cardapio', 'avisos']);
    render(<AdminPage />);

    expect(tabNames()).toEqual(['Cardápio', 'Avisos']);
    expect(screen.getByText('conteúdo cardápio')).toBeTruthy();
    expect(screen.getByText('Nutricionista')).toBeTruthy();
    // sem aba que use as perguntas, nem busca /questions (daria 403)
    expect(get).not.toHaveBeenCalled();
  });

  it('nutricionista com o Dashboard carrega as perguntas', async () => {
    as('nutricionista', ['dashboard']);
    render(<AdminPage />);

    // o relatório mensal vem junto com o Dashboard (mesma permissão)
    expect(tabNames()).toEqual(['Dashboard', 'Relatório mensal']);
    expect(await screen.findByText('conteúdo dashboard')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/questions');
  });

  it('nutricionista sem nenhuma aba vê o aviso para pedir liberação', () => {
    as('nutricionista', []);
    render(<AdminPage />);

    expect(screen.queryByRole('group', { name: 'Seções do painel' })).toBeNull();
    expect(screen.getByText(/Nenhuma seção do painel foi liberada/)).toBeTruthy();
  });

  it('usuário comum continua com "Acesso pendente"', () => {
    as('usuario', []);
    render(<AdminPage />);

    expect(screen.getByRole('heading', { name: 'Acesso pendente' })).toBeTruthy();
  });
});

describe('AdminPage — aviso do relatório mensal (RF10)', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue([]);
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('nos primeiros dias do mês, avisa e abre o relatório do mês fechado', async () => {
    vi.setSystemTime(new Date(2026, 10, 3, 10, 0)); // 03/11
    as('admin', ALL);
    render(<AdminPage />);

    expect(screen.getByText(/O relatório mensal de/).textContent).toContain('outubro de 2026');
    screen.getByRole('button', { name: 'Ver relatório' }).click();
    expect(await screen.findByText('conteúdo relatório mensal')).toBeTruthy();
    expect(screen.queryByText(/O relatório mensal de/)).toBeNull();

    // não volta no mesmo mês
    cleanup();
    render(<AdminPage />);
    expect(screen.queryByText(/O relatório mensal de/)).toBeNull();
  });

  it('depois do dia 7, sem aviso', () => {
    vi.setSystemTime(new Date(2026, 10, 12, 10, 0));
    as('admin', ALL);
    render(<AdminPage />);
    expect(screen.queryByText(/O relatório mensal de/)).toBeNull();
  });

  it('sem a aba Dashboard, sem aviso', () => {
    vi.setSystemTime(new Date(2026, 10, 3, 10, 0));
    as('nutricionista', ['cardapio']);
    render(<AdminPage />);
    expect(screen.queryByText(/O relatório mensal de/)).toBeNull();
  });
});
