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

    expect(tabNames()).toEqual(['Dashboard']);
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
