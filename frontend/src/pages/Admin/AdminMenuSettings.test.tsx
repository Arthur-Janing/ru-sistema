// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminMenuSettings } from './AdminMenuSettings';

// RF01/RF02 — itens fixos, nutricionista responsável e aviso do cardápio.

const get = vi.fn();
const put = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    put: (...args: unknown[]) => put(...args),
  },
}));

describe('AdminMenuSettings', () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
    get.mockResolvedValue({
      fixedItems: ['Arroz branco', 'Feijão'],
      nutritionist: '',
      notice: 'Cardápio sujeito a alteração.',
    });
  });
  afterEach(cleanup);

  it('carrega as configurações e salva itens (um por linha), nutricionista e aviso', async () => {
    put.mockImplementation(async (_path: string, body: unknown) => body);
    const user = userEvent.setup();
    render(<AdminMenuSettings />);

    const fixed = (await screen.findByLabelText(
      'Itens fixos (um por linha)'
    )) as HTMLTextAreaElement;
    expect(fixed.value).toBe('Arroz branco\nFeijão');

    await user.type(fixed, '\n\nProteína vegetal\n');
    await user.type(
      screen.getByLabelText('Nutricionista responsável'),
      'Cristine Arcaro CRN 12532P'
    );
    await user.click(screen.getByRole('button', { name: 'Salvar configurações' }));

    expect(put).toHaveBeenCalledWith('/menu/settings', {
      fixedItems: ['Arroz branco', 'Feijão', 'Proteína vegetal'],
      nutritionist: 'Cristine Arcaro CRN 12532P',
      notice: 'Cardápio sujeito a alteração.',
    });
    expect(await screen.findByText('Configurações do cardápio salvas.')).toBeTruthy();
  });
});
