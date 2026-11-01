// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThemeReport } from '../../types';
import { AdminCommentThemes } from './AdminCommentThemes';
import { CommentThemesPanel } from './CommentThemesPanel';

// RF08/RF09 — temas dos comentários por regras locais: o painel do
// Dashboard e o editor das palavras-chave na aba Perguntas.

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
  },
}));

const report: ThemeReport = {
  from: '2026-10-01',
  to: '2026-10-31',
  previous: { from: '2026-08-31', to: '2026-09-30' },
  comments: 120,
  classified: 90,
  withProblem: 48,
  themes: [
    {
      id: 't-temp',
      label: 'Temperatura',
      count: 30,
      previous: 18,
      withProblem: 27,
      examples: ['Comida fria de novo'],
    },
    { id: 't-elogio', label: 'Elogio', count: 22, previous: 25, withProblem: 0, examples: [] },
  ],
  truncated: false,
};

describe('CommentThemesPanel', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('pede só período e refeição, e mostra temas, variação e exemplos', async () => {
    get.mockResolvedValue(report);
    render(
      <CommentThemesPanel
        filters={{ from: '2026-10-01', to: '2026-10-31', meal: 'almoco', questionId: 'q-1' }}
      />
    );

    expect(await screen.findByText('Temperatura')).toBeTruthy();
    expect(get).toHaveBeenCalledWith(
      '/comment-themes/report?from=2026-10-01&to=2026-10-31&meal=almoco'
    );
    expect(screen.getByText(/120 comentários · 75% com tema · 40% de avaliações/)).toBeTruthy();

    const temperatura = screen.getByText('Temperatura').closest('li') as HTMLElement;
    expect(within(temperatura).getByText(/a mais que no período anterior/)).toBeTruthy();
    expect(
      within(temperatura).getByText('90% vieram de avaliações com algum problema')
    ).toBeTruthy();
    expect(within(temperatura).getByText('“Comida fria de novo”')).toBeTruthy();

    const elogio = screen.getByText('Elogio').closest('li') as HTMLElement;
    expect(within(elogio).getByText(/a menos que no período anterior/)).toBeTruthy();
    expect(within(elogio).queryByText('Exemplos')).toBeNull();
  });

  it('sem comentários no período, diz isso', async () => {
    get.mockResolvedValue({ ...report, comments: 0, classified: 0, withProblem: 0, themes: [] });
    render(<CommentThemesPanel filters={{ from: '2026-10-01', to: '2026-10-31' }} />);
    expect(await screen.findByText('Nenhum comentário no período.')).toBeTruthy();
  });
});

describe('AdminCommentThemes', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    patch.mockReset();
    get.mockResolvedValue([
      {
        id: 't-temp',
        label: 'Temperatura',
        keywords: ['fria', 'frio'],
        position: 10,
        active: true,
      },
    ]);
  });
  afterEach(cleanup);

  it('edita as palavras de um tema', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({
      id: 't-temp',
      label: 'Temperatura',
      keywords: ['fria', 'frio', 'gelad'],
      position: 10,
      active: true,
    });
    render(<AdminCommentThemes />);

    const input = await screen.findByLabelText('Palavras do tema Temperatura');
    await user.type(input, ', gelad');
    await user.click(screen.getByRole('button', { name: /Salvar/ }));
    expect(patch).toHaveBeenCalledWith('/comment-themes/t-temp', {
      keywords: ['fria', 'frio', 'gelad'],
    });
  });

  it('desativa um tema e cria outro', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({
      id: 't-temp',
      label: 'Temperatura',
      keywords: ['fria', 'frio'],
      position: 10,
      active: false,
    });
    post.mockResolvedValue({
      id: 't-beb',
      label: 'Bebidas',
      keywords: ['suco', 'cafe'],
      position: 20,
      active: true,
    });
    render(<AdminCommentThemes />);

    await user.click(await screen.findByRole('switch', { name: 'Tema Temperatura ativo' }));
    expect(patch).toHaveBeenCalledWith('/comment-themes/t-temp', { active: false });

    await user.type(screen.getByLabelText('Nome do novo tema'), 'Bebidas');
    await user.type(screen.getByLabelText('Palavras do novo tema'), 'suco, café');
    await user.click(screen.getByRole('button', { name: /Criar tema/ }));
    expect(post).toHaveBeenCalledWith('/comment-themes', {
      label: 'Bebidas',
      keywords: ['suco', 'café'],
    });
    expect(await screen.findByText('Bebidas')).toBeTruthy();
  });
});
