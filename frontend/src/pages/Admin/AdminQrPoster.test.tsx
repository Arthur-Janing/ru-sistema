// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluationLink } from '../../lib/evaluation';
import { AdminQrPoster } from './AdminQrPoster';

// RF05 — cartaz com QR code para as mesas: o link abre o Avaliar com a
// refeição já marcada.

describe('AdminQrPoster', () => {
  afterEach(cleanup);

  it('monta o link do Avaliar com a refeição do cartaz', () => {
    expect(evaluationLink('https://ru.example', 'agora')).toBe(
      'https://ru.example/?aba=avaliar&refeicao=agora'
    );
    expect(evaluationLink('https://ru.example', 'jantar')).toBe(
      'https://ru.example/?aba=avaliar&refeicao=jantar'
    );
  });

  it('troca o título e o QR conforme a refeição escolhida', async () => {
    const user = userEvent.setup();
    render(<AdminQrPoster />);

    expect(screen.getByText('Como estava a refeição?')).toBeTruthy();
    const qrAntes = screen.getByRole('img', { name: /refeicao=agora/ });
    expect(qrAntes.querySelector('path')?.getAttribute('d')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Refeição do cartaz'), 'jantar');
    expect(screen.getByText('Como estava o jantar?')).toBeTruthy();
    expect(screen.getByRole('img', { name: /refeicao=jantar/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Testar o link' }).getAttribute('href')).toContain(
      'refeicao=jantar'
    );
  });

  it('imprime só o cartaz e volta ao normal depois', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(document.body.classList.contains('printing-poster')).toBe(true);
    });
    render(<AdminQrPoster />);

    await user.click(screen.getByRole('button', { name: /Imprimir cartaz/ }));
    expect(print).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList.contains('printing-poster')).toBe(false);
  });
});
