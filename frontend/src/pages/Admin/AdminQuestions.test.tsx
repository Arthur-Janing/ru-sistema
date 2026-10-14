// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question } from '../../types';
import { AdminQuestions } from './AdminQuestions';
import { ESCALA, SIM_NAO } from '../../test-utils/answerTypes';

// RF05/RF12 — perguntas e motivos editáveis pelo painel. Aqui: o admin
// corrige o texto de um motivo já existente (PATCH /questions/reasons/:id
// com label), além de ativar/desativar.

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    patch: (...args: unknown[]) => patch(...args),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

const question: Question = {
  id: 'q1',
  code: 'sabor',
  dimension: 'Sabor',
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

describe('AdminQuestions — motivos', () => {
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
    get.mockResolvedValue({ retroDays: 3 });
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
    get.mockResolvedValue({ retroDays: 3 });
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
      dimension: 'Sabor',
      prompt: 'Como estava o sabor?',
      answerTypeId: SIM_NAO.id,
    });
    expect(onChange).toHaveBeenCalledWith([changed]);
  });
});
