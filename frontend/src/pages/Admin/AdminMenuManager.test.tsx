// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminMenuManager } from './AdminMenuManager';

// RF01/RF02 — cadastro/atualização de cardápio, incluindo a informação
// nutricional opcional (calorias, macros e alérgenos).

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    delete: vi.fn(),
  },
}));

function lastPostBody(): Record<string, unknown> {
  return post.mock.calls[post.mock.calls.length - 1][1] as Record<string, unknown>;
}

describe('AdminMenuManager', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockResolvedValue([]);
    post.mockResolvedValue({});
  });
  afterEach(cleanup);

  it('exige o prato principal', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText('Informe o prato principal.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('salva sem informação nutricional quando a seção fica vazia', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Arroz e feijão');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText('Cardápio salvo com sucesso.')).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/menu');
    expect(lastPostBody()).toMatchObject({ meal: 'almoco', mainDish: 'Arroz e feijão' });
    expect(lastPostBody().nutritionInfo).toBeUndefined();
  });

  it('cadastra o café da manhã', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.click(screen.getByRole('button', { name: 'Café da manhã' }));
    await user.type(screen.getByLabelText('Prato principal'), 'Pão com ovos');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText('Cardápio salvo com sucesso.')).toBeTruthy();
    expect(lastPostBody()).toMatchObject({ meal: 'cafe', mainDish: 'Pão com ovos' });
  });

  it('envia calorias, macros e alérgenos convertidos para o formato do backend', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.type(screen.getByLabelText('Calorias (kcal)'), '650');
    await user.type(screen.getByLabelText('Proteínas (g)'), '30.5');
    await user.type(screen.getByLabelText('Alérgenos'), 'glúten, leite; ovos');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));

    expect(await screen.findByText('Cardápio salvo com sucesso.')).toBeTruthy();
    expect(lastPostBody().nutritionInfo).toEqual({
      calorias: 650,
      proteinas: 30.5,
      alergenos: ['glúten', 'leite', 'ovos'],
    });
  });

  it('limpa o formulário depois de salvar', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.type(screen.getByLabelText('Calorias (kcal)'), '650');
    await user.click(screen.getByRole('button', { name: 'Salvar cardápio' }));
    await screen.findByText('Cardápio salvo com sucesso.');

    expect((screen.getByLabelText('Prato principal') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Calorias (kcal)') as HTMLInputElement).value).toBe('');
  });

  it('valor nutricional negativo é recusado no JavaScript, apontando o campo, sem chamar a API', async () => {
    const user = userEvent.setup();
    render(<AdminMenuManager />);

    await user.type(screen.getByLabelText('Prato principal'), 'Frango grelhado');
    await user.type(screen.getByLabelText('Calorias (kcal)'), '-5');
    // fireEvent.submit ignora o min="0" nativo e exercita a validação em JS.
    fireEvent.submit(screen.getByRole('button', { name: 'Salvar cardápio' }).closest('form')!);

    expect(
      await screen.findByText('Calorias: informe um número maior ou igual a zero.')
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});
