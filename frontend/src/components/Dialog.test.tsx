// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './Dialog';

// Diálogo próprio no lugar do confirm() nativo: foco, Esc e botões.

describe('ConfirmDialog', () => {
  afterEach(cleanup);

  it('fechado não renderiza nada', () => {
    render(
      <ConfirmDialog open={false} title="Remover?" onConfirm={() => {}} onCancel={() => {}}>
        x
      </ConfirmDialog>
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('aberto é um dialog modal nomeado pelo título, com o foco dentro', () => {
    render(
      <ConfirmDialog open title="Remover aviso?" onConfirm={() => {}} onCancel={() => {}}>
        Some da central.
      </ConfirmDialog>
    );

    const dialog = screen.getByRole('dialog', { name: 'Remover aviso?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('Esc e Cancelar chamam onCancel; Confirmar chama onConfirm', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Enviar?"
        confirmLabel="Enviar para todos"
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        Texto
      </ConfirmDialog>
    );

    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Enviar para todos' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('ocupado desabilita os botões e devolve a rolagem ao fechar', () => {
    const { rerender } = render(
      <ConfirmDialog open busy title="Enviar?" onConfirm={() => {}} onCancel={() => {}}>
        Texto
      </ConfirmDialog>
    );
    expect((screen.getByRole('button', { name: 'Aguarde…' }) as HTMLButtonElement).disabled).toBe(
      true
    );

    rerender(
      <ConfirmDialog open={false} title="Enviar?" onConfirm={() => {}} onCancel={() => {}}>
        Texto
      </ConfirmDialog>
    );
    expect(document.body.style.overflow).toBe('');
  });
});
