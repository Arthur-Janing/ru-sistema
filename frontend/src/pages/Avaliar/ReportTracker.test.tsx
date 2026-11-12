// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { saveCode } from '../../lib/trackingCodes';
import type { TrackedReport } from '../../types';
import { ImprovementsWall } from './ImprovementsWall';
import { ReportTracker } from './ReportTracker';

// RF08/RF14 — quem denunciou acompanha pelo código; o mural mostra o que
// já foi resolvido.

const get = vi.fn();
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

const resolvida: TrackedReport = {
  protocol: 'DEN-0042',
  status: 'resolvida',
  category: 'Higiene e limpeza',
  receivedOn: '2026-10-20',
  resolvedOn: '2026-10-22',
  response: { text: 'Reforçamos o uso de touca na cozinha.', on: '2026-10-22' },
  updates: [
    { status: 'em_apuracao', on: '2026-10-21' },
    { status: 'resolvida', on: '2026-10-22' },
  ],
};

describe('ReportTracker', () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
  });
  afterEach(cleanup);

  it('consulta pelo código, sem login, e mostra situação, datas e resposta', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue(resolvida);
    render(<ReportTracker />);

    await user.type(screen.getByLabelText('Código da denúncia'), 'K7Q2-MX9P-4T0B');
    await user.click(screen.getByRole('button', { name: /Consultar/ }));

    expect(await screen.findByText('DEN-0042')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/evaluations/track/K7Q2-MX9P-4T0B', { auth: false });
    expect(screen.getByText('Reforçamos o uso de touca na cozinha.')).toBeTruthy();
    expect(screen.getByText(/21\/10\/2026/)).toBeTruthy();
    expect(screen.getByText('Assunto: Higiene e limpeza')).toBeTruthy();
  });

  it('código não encontrado mostra a mensagem da API', async () => {
    const user = userEvent.setup();
    get.mockRejectedValue(new ApiError('Código não encontrado.', 404));
    render(<ReportTracker />);

    await user.type(screen.getByLabelText('Código da denúncia'), 'AAAA-BBBB-CCCC');
    await user.click(screen.getByRole('button', { name: /Consultar/ }));
    expect(await screen.findByText('Código não encontrado.')).toBeTruthy();
  });

  it('lista os códigos deste aparelho e deixa remover', async () => {
    const user = userEvent.setup();
    saveCode('AAAA-BBBB-CCCC');
    saveCode('DDDD-EEEE-FFFF');
    get.mockResolvedValue(resolvida);
    render(<ReportTracker />);

    await user.click(screen.getByRole('button', { name: 'DDDD-EEEE-FFFF' }));
    expect(get).toHaveBeenCalledWith('/evaluations/track/DDDD-EEEE-FFFF', { auth: false });

    await user.click(screen.getByRole('button', { name: 'Remover AAAA-BBBB-CCCC deste aparelho' }));
    expect(screen.queryByRole('button', { name: 'AAAA-BBBB-CCCC' })).toBeNull();
    expect(JSON.parse(localStorage.getItem('ru-sistema:denuncias') ?? '[]')).toEqual([
      'DDDD-EEEE-FFFF',
    ]);
  });
});

describe('ImprovementsWall', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('mostra as melhorias publicadas', async () => {
    get.mockResolvedValue([
      {
        category: 'Estrutura e equipamentos',
        response: 'Trocamos o balcão.',
        resolvedOn: '2026-10-25',
      },
    ]);
    render(<ImprovementsWall />);
    expect(await screen.findByText('Trocamos o balcão.')).toBeTruthy();
    expect(screen.getByText('Você falou, nós fizemos')).toBeTruthy();
    // publicação antiga, sem resumo: só a resposta
    expect(screen.queryByText('O que foi relatado')).toBeNull();
  });

  it('diz qual foi a denúncia respondida (resumo público)', async () => {
    get.mockResolvedValue([
      {
        category: 'Estrutura e equipamentos',
        summary: 'Comida fria no balcão do almoço.',
        response: 'Trocamos o balcão.',
        resolvedOn: '2026-10-25',
      },
    ]);
    render(<ImprovementsWall />);
    expect(await screen.findByText('Comida fria no balcão do almoço.')).toBeTruthy();
    expect(screen.getByText('O que foi relatado')).toBeTruthy();
    expect(screen.getByText('O que fizemos')).toBeTruthy();
    expect(screen.getByText('Trocamos o balcão.')).toBeTruthy();
  });

  it('sem nada publicado, não aparece', async () => {
    get.mockResolvedValue([]);
    const { container } = render(<ImprovementsWall />);
    await vi.waitFor(() => expect(get).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
