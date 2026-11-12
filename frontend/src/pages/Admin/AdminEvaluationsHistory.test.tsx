// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question } from '../../types';
import { defaultFilters, presetPeriod } from './filters';
import { AdminEvaluationsHistory } from './AdminEvaluationsHistory';
import { answered, ESCALA, SIM_NAO } from '../../test-utils/answerTypes';

// RF08/LGPD — a CIAE pediu que a foto anexada à avaliação possa ser baixada,
// não só vista na tela (resumo RF10/RF16). RF08 — resposta à denúncia.
// RF10/RF16 — leitura rápida: tom de cada resposta, contagem de negativas
// por avaliação e recorte "só com negativas".

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    // os testes dão a lista de avaliações; a API embrulha em { items, truncated }
    get: async (...args: unknown[]) => {
      const result = await get(...args);
      return Array.isArray(result) ? { items: result, truncated: false } : result;
    },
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

function renderHistory(questions: Question[] = []) {
  return render(
    <AdminEvaluationsHistory
      filters={defaultFilters()}
      onFiltersChange={vi.fn()}
      questions={questions}
    />
  );
}

// a lista abre recolhida; os testes que olham respostas, comentário, fotos
// ou tratamento abrem tudo antes
async function expandAll() {
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Expandir todas' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

describe('AdminEvaluationsHistory — expandir e recolher (RF16)', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('abre recolhida: o cabeçalho avisa do comentário, a seta mostra o texto', async () => {
    get.mockResolvedValue([row({ comment: 'Muito bom', comment_kind: 'comentario' })]);
    const user = userEvent.setup();
    render(
      <AdminEvaluationsHistory
        filters={defaultFilters()}
        onFiltersChange={vi.fn()}
        questions={[]}
      />
    );

    const toggle = await screen.findByRole('button', { name: /Mostrar detalhes — Almoço/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('Comentário')).toBeTruthy();
    expect(screen.queryByText('“Muito bom”')).toBeNull();

    await user.click(toggle);
    expect(screen.getByText('“Muito bom”')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Recolher detalhes — Almoço/ }));
    expect(screen.queryByText('“Muito bom”')).toBeNull();
  });

  it('"Expandir todas" abre tudo e vira "Recolher todas"', async () => {
    get.mockResolvedValue([
      row({ id: 'ev-a', comment: 'Primeiro', comment_kind: 'comentario' }),
      row({ id: 'ev-b', comment: 'Segundo', comment_kind: 'comentario' }),
    ]);
    const user = userEvent.setup();
    renderHistory();
    await expandAll();

    expect(screen.getByText('“Primeiro”')).toBeTruthy();
    expect(screen.getByText('“Segundo”')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Recolher todas' }));
    expect(screen.queryByText('“Primeiro”')).toBeNull();
    expect(screen.getByRole('button', { name: 'Expandir todas' })).toBeTruthy();
  });
});

describe('AdminEvaluationsHistory — período maior que o teto da lista', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('avisa que a lista mostra só as mais recentes, em vez de cortar calado', async () => {
    get.mockResolvedValue({ items: [row()], truncated: true });
    renderHistory();
    await expandAll();
    expect(await screen.findByText(/mais de 5\.000 avaliações/)).toBeTruthy();
  });

  it('sem corte, sem aviso', async () => {
    get.mockResolvedValue([row()]);
    renderHistory();
    await expandAll();
    await screen.findAllByText(/almoço/i);
    expect(screen.queryByText(/mais de 5\.000 avaliações/)).toBeNull();
  });
});

describe('AdminEvaluationsHistory — atalhos de período (RF16)', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('marca "30 dias" no período padrão e troca o período ao clicar em outro atalho', async () => {
    get.mockResolvedValue([row()]);
    const onFiltersChange = vi.fn();
    const filters = { ...defaultFilters(), meal: 'almoco' as const };
    const user = userEvent.setup();
    render(
      <AdminEvaluationsHistory filters={filters} onFiltersChange={onFiltersChange} questions={[]} />
    );

    const periodo = screen.getByRole('group', { name: 'Período' });
    expect(
      within(periodo).getByRole('button', { name: '30 dias' }).getAttribute('aria-pressed')
    ).toBe('true');

    await user.click(within(periodo).getByRole('button', { name: 'Hoje' }));
    // mantém os outros filtros; só o período muda
    expect(onFiltersChange).toHaveBeenLastCalledWith({
      ...filters,
      from: filters.to,
      to: filters.to,
    });

    await user.click(within(periodo).getByRole('button', { name: '7 dias' }));
    expect(onFiltersChange).toHaveBeenLastCalledWith({
      ...filters,
      ...presetPeriod(7),
    });
  });

  it('período escolhido à mão não marca nenhum atalho', async () => {
    get.mockResolvedValue([row()]);
    const { to } = defaultFilters();
    render(
      <AdminEvaluationsHistory
        filters={{ from: presetPeriod(4).from, to }}
        onFiltersChange={vi.fn()}
        questions={[]}
      />
    );

    const periodo = screen.getByRole('group', { name: 'Período' });
    for (const button of within(periodo).getAllByRole('button')) {
      expect(button.getAttribute('aria-pressed')).toBe('false');
    }
    expect(screen.getByLabelText('De')).toBeTruthy();
    expect(screen.getByLabelText('Até')).toBeTruthy();
  });
});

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
    await expandAll();

    const baixar = await screen.findByRole('link', { name: /baixar imagem 1/i });
    expect(baixar.getAttribute('href')).toBe('https://download/x.jpg');
    expect(baixar.hasAttribute('download')).toBe(true);

    const ver = screen.getByRole('link', { name: /imagem 1 anexada/i });
    expect(ver.getAttribute('href')).toBe('https://view/x.jpg');
  });

  it('imagem indisponível (url nula) não mostra link de baixar', async () => {
    get.mockResolvedValue([row({ attachments: [{ id: 'att-1', url: null, downloadUrl: null }] })]);

    renderHistory();
    await expandAll();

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
    await expandAll();

    await screen.findByText('“Muito bom”');
    expect(screen.queryByText('Tratamento da denúncia')).toBeNull();
  });

  it('denúncia nova aparece como "Recebida", sem tratamento registrado', async () => {
    get.mockResolvedValue([denuncia]);
    renderHistory();
    await expandAll();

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
    await expandAll();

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
    await expandAll();

    await user.click(await screen.findByRole('button', { name: 'Registrar tratamento' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Registrar tratamento' })).toBeTruthy();
  });
});

describe('AdminEvaluationsHistory — leitura rápida das respostas (RF10/RF16)', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  const questions: Question[] = [
    {
      id: 'q-comida',
      code: 'comida',
      dimension: 'Comida',
      indicator_id: 'ind-Comida',
      prompt: 'Como estava a comida?',
      answer_type_id: ESCALA.id,
      answer_type: ESCALA,
      required: true,
      position: 1,
      active: true,
      reasons: [
        { id: 'r-fria', question_id: 'q-comida', label: 'Comida fria', position: 1, active: true },
      ],
    },
    {
      id: 'q-limpeza',
      code: 'limpeza',
      dimension: 'Limpeza das mesas',
      indicator_id: 'ind-Limpeza das mesas',
      prompt: 'E a limpeza?',
      answer_type_id: ESCALA.id,
      answer_type: ESCALA,
      required: true,
      position: 2,
      active: true,
      reasons: [],
    },
    {
      id: 'q-cardapio',
      code: 'cardapio',
      dimension: 'Cardápio',
      indicator_id: 'ind-Cardápio',
      prompt: 'O cardápio foi cumprido?',
      answer_type_id: SIM_NAO.id,
      answer_type: SIM_NAO,
      required: true,
      position: 3,
      active: true,
      reasons: [],
    },
  ];

  const comProblema = row({
    id: 'ev-ruim',
    evaluation_answers: [
      {
        question_id: 'q-comida',
        option_id: 'ruim',
        option: answered('ruim'),
        detail: null,
        evaluation_answer_reasons: [{ reason_id: 'r-fria' }],
      },
      {
        question_id: 'q-limpeza',
        option_id: 'regular',
        option: answered('regular'),
        detail: null,
        evaluation_answer_reasons: [],
      },
      {
        question_id: 'q-cardapio',
        option_id: 'nao',
        option: answered('nao'),
        detail: null,
        evaluation_answer_reasons: [],
      },
    ],
  });

  const semProblema = row({
    id: 'ev-bom',
    meal: 'jantar',
    evaluation_answers: [
      {
        question_id: 'q-comida',
        option_id: 'otimo',
        option: answered('otimo'),
        detail: null,
        evaluation_answer_reasons: [],
      },
      {
        question_id: 'q-limpeza',
        option_id: 'bom',
        option: answered('bom'),
        detail: null,
        evaluation_answer_reasons: [],
      },
      {
        question_id: 'q-cardapio',
        option_id: 'sim',
        option: answered('sim'),
        detail: null,
        evaluation_answer_reasons: [],
      },
    ],
  });

  it('colore a resposta pelo tom: Regular é neutro, não positivo', async () => {
    get.mockResolvedValue([comProblema]);
    renderHistory(questions);
    await expandAll();

    const ruim = await screen.findByText('Ruim');
    expect(ruim.className).toContain('badge-red');
    expect(ruim.closest('.evaluation-answer')!.className).toContain('evaluation-answer--negative');
    expect(screen.getByText('Regular').className).toContain('badge-mustard');
    expect(screen.getByText('Não').className).toContain('badge-red');
    // o motivo da negativa aparece junto da resposta
    expect(screen.getByText('Comida fria')).toBeTruthy();
  });

  it('cada avaliação diz no cabeçalho quantas negativas teve', async () => {
    get.mockResolvedValue([comProblema, semProblema]);
    renderHistory(questions);
    await expandAll();

    expect(await screen.findByText('2 negativas')).toBeTruthy();
    expect(screen.getByText('Nenhuma negativa')).toBeTruthy();
    expect(
      screen.getByText('2 avaliações com esses filtros · 1 com respostas negativas')
    ).toBeTruthy();
  });

  it('"Com negativas" esconde as avaliações sem resposta negativa', async () => {
    get.mockResolvedValue([comProblema, semProblema]);
    const user = userEvent.setup();
    renderHistory(questions);
    await expandAll();

    await screen.findByText('Nenhuma negativa');
    await user.click(screen.getByRole('button', { name: 'Com negativas (1)' }));

    expect(screen.queryByText('Nenhuma negativa')).toBeNull();
    expect(screen.getByText('2 negativas')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Todas (2)' }));
    expect(screen.getByText('Nenhuma negativa')).toBeTruthy();
  });

  it('comentário comum e denúncia ganham rótulo no bloco do texto', async () => {
    get.mockResolvedValue([
      row({ id: 'ev-c', comment: 'Muito bom', comment_kind: 'comentario' }),
      row({
        id: 'ev-d',
        comment: 'Barata',
        comment_kind: 'denuncia',
        treatment: { status: 'recebida', note: null, updatedAt: null, updatedByName: null },
      }),
    ]);
    renderHistory(questions);
    await expandAll();

    const comentario = (await screen.findByText('“Muito bom”')).closest('figure')!;
    expect(within(comentario).getByText('Comentário')).toBeTruthy();
    const denuncia = screen.getByText('“Barata”').closest('figure')!;
    expect(within(denuncia).getByText('Denúncia')).toBeTruthy();
  });
});
