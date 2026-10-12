// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultFilters } from './filters';
import { AdminEvaluationsHistory } from './AdminEvaluationsHistory';

// RF08/LGPD — a CIAE pediu que a foto anexada à avaliação possa ser baixada,
// não só vista na tela (resumo RF10/RF16). RF08 — resposta à denúncia.

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    patch: (...args: unknown[]) => patch(...args),
  },
}));

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ev-1',
    meal_date: '2026-10-01',
    meal: 'almoco',
    comment: null,
    comment_kind: null,
    created_at: '2026-10-01T12:00:00Z',
    treatment: null,
    attachments: [],
    evaluation_answers: [],
    ...overrides,
  };
}

function renderHistory() {
  return render(
    <AdminEvaluationsHistory filters={defaultFilters()} onFiltersChange={vi.fn()} questions={[]} />
  );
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

    renderHistory();

    const baixar = await screen.findByRole('link', { name: /baixar imagem 1/i });
    expect(baixar.getAttribute('href')).toBe('https://download/x.jpg');
    expect(baixar.hasAttribute('download')).toBe(true);

    const ver = screen.getByRole('link', { name: /imagem 1 anexada/i });
    expect(ver.getAttribute('href')).toBe('https://view/x.jpg');
  });

  it('imagem indisponível (url nula) não mostra link de baixar', async () => {
    get.mockResolvedValue([row({ attachments: [{ id: 'att-1', url: null, downloadUrl: null }] })]);

    renderHistory();

    expect(await screen.findByText(/imagem 1 indisponível/i)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /baixar/i })).toBeNull();
  });
});

describe('AdminEvaluationsHistory — tratamento da denúncia (RF08)', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
  });
  afterEach(cleanup);

  const denuncia = row({
    comment: 'Barata perto do buffet',
    comment_kind: 'denuncia',
    treatment: { status: 'recebida', note: null, updatedAt: null, updatedByName: null },
  });

  it('comentário comum não tem painel de tratamento', async () => {
    get.mockResolvedValue([row({ comment: 'Muito bom', comment_kind: 'comentario' })]);
    renderHistory();

    await screen.findByText('“Muito bom”');
    expect(screen.queryByText('Tratamento da denúncia')).toBeNull();
  });

  it('denúncia nova aparece como "Recebida", sem tratamento registrado', async () => {
    get.mockResolvedValue([denuncia]);
    renderHistory();

    const item = (await screen.findByText('Tratamento da denúncia')).closest('li')!;
    expect(within(item).getByText('Recebida')).toBeTruthy();
    expect(within(item).getByText('Ainda sem tratamento registrado.')).toBeTruthy();
    expect(within(item).getByRole('button', { name: 'Registrar tratamento' })).toBeTruthy();
  });

  it('registra situação e anotação e mostra quem/quando', async () => {
    get.mockResolvedValue([denuncia]);
    patch.mockResolvedValue({
      status: 'em_apuracao',
      note: 'Equipe orientada.',
      updatedAt: '2026-10-02T14:30:00Z',
      updatedByName: 'Admin Teste',
    });
    const user = userEvent.setup();
    renderHistory();

    await user.click(await screen.findByRole('button', { name: 'Registrar tratamento' }));
    await user.click(screen.getByRole('button', { name: 'Em apuração' }));
    await user.type(screen.getByLabelText('O que foi feito'), 'Equipe orientada.');
    await user.click(screen.getByRole('button', { name: 'Salvar tratamento' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/treatment', {
      status: 'em_apuracao',
      note: 'Equipe orientada.',
    });
    const item = (await screen.findByText('Equipe orientada.')).closest('li')!;
    expect(within(item).getByText(/registrado por Admin Teste em/)).toBeTruthy();
    expect(within(item).getAllByText('Em apuração').length).toBeGreaterThan(0);
    expect(within(item).getByRole('button', { name: 'Atualizar tratamento' })).toBeTruthy();
  });

  it('cancelar a edição não chama a API', async () => {
    get.mockResolvedValue([denuncia]);
    const user = userEvent.setup();
    renderHistory();

    await user.click(await screen.findByRole('button', { name: 'Registrar tratamento' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Registrar tratamento' })).toBeTruthy();
  });
});
