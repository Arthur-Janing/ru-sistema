// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultFilters } from './filters';
import { AdminEvaluationsHistory } from './AdminEvaluationsHistory';

// RF08/LGPD — a CIAE pediu que a foto anexada à avaliação possa ser baixada,
// não só vista na tela (resumo RF10/RF16).

const get = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ev-1',
    meal_date: '2026-10-01',
    meal: 'almoco',
    comment: null,
    comment_kind: null,
    created_at: '2026-10-01T12:00:00Z',
    attachments: [],
    evaluation_answers: [],
    ...overrides,
  };
}

describe('AdminEvaluationsHistory — imagens anexadas', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('mostra um link "Baixar" com a downloadUrl, além do link de visualização', async () => {
    get.mockResolvedValue([
      row({
        attachments: [
          { id: 'att-1', url: 'https://view/x.jpg', downloadUrl: 'https://download/x.jpg' },
        ],
      }),
    ]);

    render(
      <AdminEvaluationsHistory
        filters={defaultFilters()}
        onFiltersChange={vi.fn()}
        questions={[]}
      />
    );

    const baixar = await screen.findByRole('link', { name: /baixar imagem 1/i });
    expect(baixar.getAttribute('href')).toBe('https://download/x.jpg');
    expect(baixar.hasAttribute('download')).toBe(true);

    const ver = screen.getByRole('link', { name: /imagem 1 anexada/i });
    expect(ver.getAttribute('href')).toBe('https://view/x.jpg');
  });

  it('imagem indisponível (url nula) não mostra link de baixar', async () => {
    get.mockResolvedValue([row({ attachments: [{ id: 'att-1', url: null, downloadUrl: null }] })]);

    render(
      <AdminEvaluationsHistory
        filters={defaultFilters()}
        onFiltersChange={vi.fn()}
        questions={[]}
      />
    );

    expect(await screen.findByText(/imagem 1 indisponível/i)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /baixar/i })).toBeNull();
  });
});
