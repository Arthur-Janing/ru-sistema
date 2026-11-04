// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question, QuestionIndicator } from '../../types';
import { AdminQuestions } from './AdminQuestions';
import { ESCALA, SIM_NAO } from '../../test-utils/answerTypes';

// RF05/RF12 — perguntas e motivos editáveis pelo painel. Aqui: o admin
// corrige o texto de um motivo já existente (PATCH /questions/reasons/:id
// com label), além de ativar/desativar.

const get = vi.fn();
const patch = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    patch: (...args: unknown[]) => patch(...args),
    post: (...args: unknown[]) => post(...args),
    put: vi.fn(),
  },
}));

const question: Question = {
  id: 'q1',
  code: 'sabor',
  dimension: 'Sabor',
  indicator_id: 'ind-sabor',
  prompt: 'Como estava o sabor?',
  answer_type_id: ESCALA.id,
  answer_type: ESCALA,
  required: true,
  position: 10,
  active: true,
  reasons: [
    { id: 'r1', question_id: 'q1', label: 'Sem tempero', position: 10, active: true },
    { id: 'r2', question_id: 'q1', label: 'Salgado demais', position: 20, active: false },
  ],
};

const INDICATORS: QuestionIndicator[] = [
  { id: 'ind-sabor', name: 'Sabor', position: 10, active: true },
  { id: 'ind-sobremesa', name: 'Sobremesa', position: 20, active: true },
  { id: 'ind-antigo', name: 'Antigo', position: 30, active: false },
];

// GET /questions/settings e GET /questions/indicators
function mockGets() {
  get.mockImplementation((path: string) =>
    Promise.resolve(path === '/questions/indicators' ? INDICATORS : { retroDays: 3 })
  );
}

describe('AdminQuestions — motivos', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
    mockGets();
  });
  afterEach(cleanup);

  it('edita o texto de um motivo e mostra o texto novo', async () => {
    const renamed: Question = {
      ...question,
      reasons: [{ ...question.reasons[0], label: 'Pouco tempero' }, question.reasons[1]],
    };
    patch.mockResolvedValue(renamed);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={onChange}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Editar motivo "Sem tempero"' }));
    const input = screen.getByLabelText('Texto do motivo') as HTMLInputElement;
    expect(input.value).toBe('Sem tempero');

    await user.clear(input);
    await user.type(input, 'Pouco tempero{enter}');

    expect(patch).toHaveBeenCalledWith('/questions/reasons/r1', { label: 'Pouco tempero' });
    expect(onChange).toHaveBeenCalledWith([renamed]);
  });

  it('cancelar não chama a API e mantém o texto antigo', async () => {
    const user = userEvent.setup();
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={vi.fn()}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Editar motivo "Sem tempero"' }));
    await user.type(screen.getByLabelText('Texto do motivo'), ' extra');
    await user.click(screen.getByRole('button', { name: 'Cancelar edição do motivo' }));

    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByText('Sem tempero')).toBeTruthy();
    expect(screen.queryByLabelText('Texto do motivo')).toBeNull();
  });

  it('texto igual ao atual só fecha a edição, sem chamar a API', async () => {
    const user = userEvent.setup();
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={vi.fn()}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Editar motivo "Sem tempero"' }));
    await user.click(screen.getByRole('button', { name: 'Salvar motivo "Sem tempero"' }));

    expect(patch).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Texto do motivo')).toBeNull();
  });

  it('erro da API mantém a edição aberta e mostra a mensagem', async () => {
    const { ApiError } = await import('../../lib/api');
    patch.mockRejectedValue(new ApiError('Essa pergunta já tem um motivo com esse texto', 409));
    const user = userEvent.setup();
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={vi.fn()}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Editar motivo "Sem tempero"' }));
    const input = screen.getByLabelText('Texto do motivo');
    await user.clear(input);
    await user.type(input, 'Salgado demais{enter}');

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Essa pergunta já tem um motivo com esse texto'
    );
    expect((screen.getByLabelText('Texto do motivo') as HTMLInputElement).value).toBe(
      'Salgado demais'
    );
  });

  it('a caixa continua ativando/desativando o motivo', async () => {
    patch.mockResolvedValue(question);
    const user = userEvent.setup();
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={vi.fn()}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );

    const list = screen.getByText('Salgado demais').closest('ul') as HTMLElement;
    await user.click(within(list).getByLabelText('Salgado demais'));

    expect(patch).toHaveBeenCalledWith('/questions/reasons/r2', { active: true });
  });
});

// RF05/RF12 — o admin troca o tipo de resposta de uma pergunta já existente
// (PATCH /questions/:id com answerTypeId) junto do texto.
describe('AdminQuestions — tipo de resposta', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
    mockGets();
  });
  afterEach(cleanup);

  it('mostra o tipo atual e a prévia das opções', () => {
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={vi.fn()}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );
    expect(screen.getByText(/Sabor · Ótimo a Péssimo/)).toBeTruthy();
    expect(
      screen.getByText('Ótimo · Bom · Regular · Ruim · Péssimo — indica problema: Ruim, Péssimo')
    ).toBeTruthy();
  });

  it('editar a pergunta permite trocar o tipo e envia answerTypeId só se mudou', async () => {
    const changed: Question = { ...question, answer_type_id: SIM_NAO.id, answer_type: SIM_NAO };
    patch.mockResolvedValue(changed);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <AdminQuestions
        questions={[question]}
        onQuestionsChange={onChange}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Editar "Sabor"' }));
    await user.selectOptions(screen.getByLabelText('Tipo de resposta'), SIM_NAO.id);
    expect(screen.getByText(/As respostas já dadas continuam ligadas/)).toBeTruthy();
    const form = screen.getByLabelText('Tipo de resposta').closest('form') as HTMLElement;
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));

    expect(patch).toHaveBeenCalledWith('/questions/q1', {
      prompt: 'Como estava o sabor?',
      answerTypeId: SIM_NAO.id,
    });
    expect(onChange).toHaveBeenCalledWith([changed]);
  });
});

// RF05 — o indicador da pergunta é escolhido de uma lista cadastrada no
// painel (sql/028), não digitado.
describe('AdminQuestions — indicador', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
    post.mockReset();
    mockGets();
  });
  afterEach(cleanup);

  function renderQuestions(onChange = vi.fn(), questions = [question]) {
    render(
      <AdminQuestions
        questions={questions}
        onQuestionsChange={onChange}
        answerTypes={[ESCALA, SIM_NAO]}
        onAnswerTypesChange={vi.fn()}
      />
    );
    return onChange;
  }

  it('editar mostra a lista de indicadores ativos e envia indicatorId só se mudou', async () => {
    patch.mockResolvedValue({ ...question, indicator_id: 'ind-sobremesa', dimension: 'Sobremesa' });
    const user = userEvent.setup();
    renderQuestions();
    await screen.findByText('Sobremesa');

    await user.click(screen.getByRole('button', { name: 'Editar "Sabor"' }));
    const select = screen.getByLabelText('Indicador') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.value).toBe('ind-sabor');
    // o desativado não aparece para escolha
    expect([...select.options].map((o) => o.textContent)).toEqual(['Sabor', 'Sobremesa']);

    await user.selectOptions(select, 'ind-sobremesa');
    await user.click(within(select.closest('form')!).getByRole('button', { name: 'Salvar' }));

    expect(patch).toHaveBeenCalledWith('/questions/q1', {
      prompt: 'Como estava o sabor?',
      indicatorId: 'ind-sobremesa',
    });
  });

  it('avisa quando outra pergunta ativa já usa o indicador escolhido', async () => {
    const other: Question = {
      ...question,
      id: 'q2',
      code: 'sobremesa',
      indicator_id: 'ind-sobremesa',
      dimension: 'Sobremesa',
      prompt: 'Como estava a sobremesa?',
      position: 20,
    };
    const user = userEvent.setup();
    renderQuestions(vi.fn(), [question, other]);
    await screen.findAllByText(/Sobremesa/);

    await user.click(screen.getByRole('button', { name: 'Editar "Sabor"' }));
    const select = screen.getByLabelText('Indicador') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Sabor',
      'Sobremesa · já usado',
    ]);

    await user.selectOptions(select, 'ind-sobremesa');
    expect(screen.getByText(/Também usado em “Como estava a sobremesa\?”/)).toBeTruthy();
  });

  it('nova pergunta escolhe o indicador da lista e o código sai do nome dele', async () => {
    const created: Question = {
      ...question,
      id: 'q9',
      code: 'sobremesa',
      indicator_id: 'ind-sobremesa',
      dimension: 'Sobremesa',
      prompt: 'Como estava a sobremesa?',
      position: 20,
    };
    post.mockResolvedValue(created);
    const user = userEvent.setup();
    const onChange = renderQuestions();
    await screen.findByText('Sobremesa');

    await user.click(screen.getByRole('button', { name: /Nova pergunta/ }));
    const form = screen.getByRole('heading', { name: 'Nova pergunta' }).closest('form')!;
    await user.selectOptions(within(form).getByLabelText('Indicador'), 'ind-sobremesa');
    await user.type(within(form).getByLabelText('Pergunta'), 'Como estava a sobremesa?');
    await user.click(within(form).getByRole('button', { name: 'Criar pergunta' }));

    expect(post).toHaveBeenCalledWith(
      '/questions',
      expect.objectContaining({
        code: 'sobremesa',
        indicatorId: 'ind-sobremesa',
        prompt: 'Como estava a sobremesa?',
      })
    );
    expect(post.mock.calls[0][1]).not.toHaveProperty('dimension');
    expect(onChange).toHaveBeenCalledWith([question, created]);
  });

  it('renomear um indicador atualiza o nome nas perguntas que o usam', async () => {
    patch.mockResolvedValue({ ...INDICATORS[0], name: 'Sabor da comida' });
    const user = userEvent.setup();
    const onChange = renderQuestions();
    await screen.findByText('Sobremesa');

    const panel = screen.getByRole('region', { name: 'Indicadores' });
    expect(within(panel).getByText('· 1 pergunta')).toBeTruthy();
    await user.click(within(panel).getByRole('button', { name: 'Renomear indicador "Sabor"' }));
    const input = within(panel).getByLabelText('Nome do indicador');
    await user.clear(input);
    await user.type(input, 'Sabor da comida{enter}');

    expect(patch).toHaveBeenCalledWith('/questions/indicators/ind-sabor', {
      name: 'Sabor da comida',
    });
    expect(onChange).toHaveBeenCalledWith([{ ...question, dimension: 'Sabor da comida' }]);
  });

  it('cria um indicador novo pelo painel', async () => {
    post.mockResolvedValue({ id: 'ind-novo', name: 'Bebidas', position: 40, active: true });
    const user = userEvent.setup();
    renderQuestions();
    await screen.findByText('Sobremesa');

    await user.type(screen.getByLabelText('Nome do novo indicador'), 'Bebidas');
    await user.click(screen.getByRole('button', { name: /Criar indicador/ }));

    expect(post).toHaveBeenCalledWith('/questions/indicators', { name: 'Bebidas' });
    expect(await screen.findByText('Bebidas')).toBeTruthy();
  });
});
