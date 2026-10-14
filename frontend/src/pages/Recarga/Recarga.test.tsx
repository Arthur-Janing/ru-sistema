// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECARGA_URL, RecargaPage } from '.';

// Recarga do cartão — passagem para o app.ufsc.br (sistema oficial da UFSC).
// O site não pode ser embutido (X-Frame-Options: DENY), então a tela abre o
// link numa aba nova e reconhece quando a pessoa volta.

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
}

function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
}

describe('RecargaPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    setOnline(true);
    setVisibility('visible');
  });
  afterEach(cleanup);

  it('abre o login da UFSC numa aba nova, sem vazar a janela do app', () => {
    render(<RecargaPage onNavigate={vi.fn()} />);

    const link = screen.getByRole('link', { name: /abrir recarga no app\.ufsc\.br/i });
    expect(link.getAttribute('href')).toBe(RECARGA_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('ao voltar para o app depois de abrir a recarga, confirma que o crédito entra sozinho', () => {
    render(<RecargaPage onNavigate={vi.fn()} />);
    expect(screen.queryByText(/de volta ao ru sistema/i)).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: /abrir recarga/i }));
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(screen.queryByText(/de volta ao ru sistema/i)).toBeNull();

    setVisibility('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText(/de volta ao ru sistema/i)).toBeTruthy();
  });

  it('"Ver o cardápio" no aviso de volta leva à aba do cardápio e some com o aviso', async () => {
    sessionStorage.setItem('ru:recarga-aberta-em', String(Date.now()));
    const onNavigate = vi.fn();
    render(<RecargaPage onNavigate={onNavigate} />);

    await userEvent.click(screen.getByRole('button', { name: 'Ver o cardápio' }));

    expect(onNavigate).toHaveBeenCalledWith('cardapio');
    expect(sessionStorage.getItem('ru:recarga-aberta-em')).toBeNull();
  });

  it('não mostra o aviso de volta se a recarga foi aberta há muito tempo', () => {
    sessionStorage.setItem('ru:recarga-aberta-em', String(Date.now() - 2 * 60 * 60 * 1000));
    render(<RecargaPage onNavigate={vi.fn()} />);

    expect(screen.queryByText(/de volta ao ru sistema/i)).toBeNull();
  });

  it('sem conexão avisa e não abre o link', () => {
    setOnline(false);
    render(<RecargaPage onNavigate={vi.fn()} />);

    expect(screen.getByText(/sem conexão agora/i)).toBeTruthy();
    const link = screen.getByRole('link', { name: /abrir recarga/i });
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(fireEvent.click(link)).toBe(false); // preventDefault
    expect(sessionStorage.getItem('ru:recarga-aberta-em')).toBeNull();
  });
});
