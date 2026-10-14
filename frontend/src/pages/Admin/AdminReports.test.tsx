// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationRow } from '../../types';
import { AdminReports } from './AdminReports';

// RF08 — aba "Denúncias": só o que foi enviado como denúncia, aberta nas que
// ainda pedem ação (recebida / em apuração), com o tratamento no card.

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    patch: (...args: unknown[]) => patch(...args),
  },
}));

function report(overrides: Partial<EvaluationRow> = {}): EvaluationRow {
  return {
    id: 'ev-1',
    meal_date: '2026-10-01',
    meal: 'almoco',
    comment: 'Cabelo na comida',
    comment_kind: 'denuncia',
    created_at: '2026-10-01T15:00:00Z',
    treatment: { status: 'recebida', note: null, updatedAt: null, updatedByName: null },
    attachments: [],
    evaluation_answers: [],
    ...overrides,
  };
}

const rows: EvaluationRow[] = [
  report(),
  report({
    id: 'ev-2',
    comment: 'Bandeja suja',
    treatment: {
      status: 'em_apuracao',
      note: 'Verificando com a equipe',
      updatedAt: '2026-10-02T10:00:00Z',
      updatedByName: 'Ana',
    },
  }),
  report({
    id: 'ev-3',
    comment: 'Suco azedo',
    treatment: {
      status: 'resolvida',
      note: 'Lote trocado',
      updatedAt: '2026-10-03T10:00:00Z',
      updatedByName: 'Ana',
    },
  }),
];

describe('AdminReports', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
    get.mockResolvedValue(rows);
  });
  afterEach(cleanup);

  it('pede só denúncias à API e abre nas que estão em aberto', async () => {
    render(<AdminReports questions={[]} />);

    expect(await screen.findByText('“Cabelo na comida”')).toBeTruthy();
    expect(get.mock.calls[0][0]).toMatch(
      /^\/evaluations\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}&commentKind=denuncia$/
    );

    // recebida e em apuração aparecem; resolvida não
    expect(screen.getByText('“Bandeja suja”')).toBeTruthy();
    expect(screen.queryByText('“Suco azedo”')).toBeNull();
    expect(screen.getByText('2 denúncias em aberto')).toBeTruthy();

    // contadores por situação na mesma resposta
    const group = screen.getByRole('group', { name: 'Situação' });
    expect(within(group).getByRole('button', { name: 'Em aberto (2)' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: 'Resolvida (1)' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: 'Todas (3)' })).toBeTruthy();
  });

  it('filtra pela situação sem nova chamada à API', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} />);
    await screen.findByText('“Cabelo na comida”');

    await user.click(screen.getByRole('button', { name: 'Resolvida (1)' }));

    expect(screen.getByText('“Suco azedo”')).toBeTruthy();
    expect(screen.queryByText('“Cabelo na comida”')).toBeNull();
    expect(screen.getByText('1 denúncia resolvida')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('sem denúncias em aberto mostra o estado "tudo resolvido"', async () => {
    get.mockResolvedValue([rows[2]]);
    render(<AdminReports questions={[]} />);

    expect(await screen.findByText('Nenhuma denúncia em aberto')).toBeTruthy();
  });

  it('registra o tratamento direto no card e atualiza a situação', async () => {
    patch.mockResolvedValue({
      status: 'resolvida',
      note: 'Equipe orientada',
      updatedAt: '2026-10-05T10:00:00Z',
      updatedByName: 'Ana',
    });
    const user = userEvent.setup();
    render(<AdminReports questions={[]} />);
    await screen.findByText('“Cabelo na comida”');

    const card = screen.getByText('“Cabelo na comida”').closest('li') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: 'Registrar tratamento' }));
    await user.click(within(card).getByRole('button', { name: 'Resolvida' }));
    await user.type(within(card).getByLabelText('O que foi feito'), 'Equipe orientada');
    await user.click(within(card).getByRole('button', { name: 'Salvar tratamento' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/treatment', {
      status: 'resolvida',
      note: 'Equipe orientada',
    });
    // resolvida sai da lista "em aberto"
    expect(await screen.findByText('1 denúncia em aberto')).toBeTruthy();
    expect(screen.queryByText('“Cabelo na comida”')).toBeNull();
  });
});
