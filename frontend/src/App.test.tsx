// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

// RF12 — os links de redefinição de senha e de convite do Supabase abrem o
// app com #access_token=...&type=recovery (ou type=invite). O App precisa
// detectar isso, mostrar a tela de senha no lugar da navegação normal e
// limpar o token da URL depois.

const post = vi.fn();
// o jsdom não implementa window.scrollTo (o App volta ao topo ao trocar de aba)
const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

vi.mock('./hooks/useAuth', () => ({
  useAuth: () => ({ user: null, loading: false, error: null, login: vi.fn(), logout: vi.fn() }),
}));
vi.mock('./hooks/useMenuNotifications', () => ({
  useMenuNotifications: () => ({ hasNewMenu: false, dismiss: vi.fn() }),
}));
vi.mock('./lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lib/api')>()),
  api: {
    get: vi.fn().mockResolvedValue([]),
    post: (...args: unknown[]) => post(...args),
  },
}));

describe('App — link de recuperação de senha', () => {
  beforeEach(() => {
    post.mockReset();
    window.history.replaceState(null, '', '/');
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it('sem token na URL mostra o app normal', () => {
    render(<App />);

    expect(screen.getByText('RU Sistema')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Nova senha' })).toBeNull();
  });

  it('#access_token sem type=recovery NÃO abre a tela de nova senha', () => {
    window.location.hash = '#access_token=abc&token_type=bearer';

    render(<App />);

    expect(screen.getByText('RU Sistema')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Nova senha' })).toBeNull();
  });

  it('#access_token&type=recovery mostra a tela de nova senha no lugar do app', () => {
    window.location.hash = '#access_token=tok123&refresh_token=x&type=recovery';

    render(<App />);

    expect(screen.getByRole('heading', { name: 'Nova senha' })).toBeTruthy();
    expect(screen.queryByText('RU Sistema')).toBeNull();
  });

  // RF12 — convite de um admin: o link do e-mail chega com type=invite
  it('#access_token&type=invite mostra a tela de criar senha', () => {
    window.location.hash = '#access_token=tok-convite&refresh_token=x&type=invite';

    render(<App />);

    expect(screen.getByRole('heading', { name: 'Criar sua senha' })).toBeTruthy();
    expect(screen.queryByText('RU Sistema')).toBeNull();
  });

  it('depois de trocar a senha, limpa o token da URL e volta ao app (aba Admin)', async () => {
    post.mockResolvedValue({ message: 'ok' });
    window.location.hash = '#access_token=tok123&type=recovery';
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText('Nova senha'), 'senha-nova-123');
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senha-nova-123');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(post).toHaveBeenCalledWith(
      '/auth/reset-password',
      { accessToken: 'tok123', newPassword: 'senha-nova-123' },
      { auth: false }
    );

    await user.click(await screen.findByRole('button', { name: 'Ir para o login' }));

    expect(window.location.hash).toBe('');
    expect(screen.getByText('RU Sistema')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Painel administrativo' })).toBeTruthy();
  });

  it('link vencido (#error_code=otp_expired) explica o que houve e leva ao login', async () => {
    // formato do redirecionamento de erro do Supabase Auth no fluxo implícito
    window.location.hash =
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
    const user = userEvent.setup();
    render(<App />);

    // antes: caía no cardápio, sem nenhuma explicação
    expect(screen.getByRole('heading', { name: 'Link expirado' })).toBeTruthy();
    expect(screen.queryByText('RU Sistema')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Ir para o login' }));

    expect(window.location.hash).toBe('');
    expect(screen.getByRole('heading', { name: 'Painel administrativo' })).toBeTruthy();
  });
});

describe('App — abrir numa aba pela URL (RF15, clique na notificação push)', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it('?aba=admin abre a aba Admin e tira o parâmetro da URL', () => {
    window.history.replaceState(null, '', '/?aba=admin');

    render(<App />);

    expect(screen.getByRole('button', { name: 'Admin' }).getAttribute('aria-current')).toBe('page');
    expect(window.location.search).toBe('');
  });

  it('aba desconhecida cai no Cardápio', () => {
    window.history.replaceState(null, '', '/?aba=qualquer');

    render(<App />);

    expect(screen.getByRole('button', { name: 'Cardápio' }).getAttribute('aria-current')).toBe(
      'page'
    );
  });
});

// RNF Usabilidade — no celular, trocar de tela pela barra inferior começa do
// topo; abrir o app não mexe na rolagem (o navegador restaura num refresh).
describe('App — rolagem ao trocar de tela', () => {
  beforeEach(() => {
    scrollTo.mockClear();
  });
  afterEach(cleanup);

  it('volta ao topo só quando a aba muda', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(scrollTo).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Recarga' }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);

    // tocar na aba em que já está não rola de novo
    await user.click(screen.getByRole('button', { name: 'Recarga' }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
