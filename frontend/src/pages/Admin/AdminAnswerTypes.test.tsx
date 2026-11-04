// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import type { AnswerType, Question } from '../../types';
import { ESCALA, SIM_NAO } from '../../test-utils/answerTypes';
import { AdminAnswerTypes } from './AdminAnswerTypes';

// RF05/RF12 — tipos de resposta criados e editados pelo painel, sem código.

const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: vi.fn(),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
    put: vi.fn(),
    delete: (...args: unknown[]) => del(...args),
  },
}));

const question: Question = {
  id: 'q1',
  code: 'comida',
  dimension: 'Comida',
  indicator_id: 'ind-Comida',
  prompt: 'Como estava a comida?',
  answer_type_id: ESCALA.id,
  answer_type: ESCALA,
  required: true,
  position: 10,
  active: true,
  reasons: [],
};

function renderTypes(onChange = vi.fn(), onTypesChanged = vi.fn()) {
  render(
    <AdminAnswerTypes
      answerTypes={[ESCALA, SIM_NAO]}
      questions={[question]}
      onChange={onChange}
      onTypesChanged={onTypesChanged}
    />
  );
  return { onChange, onTypesChanged };
}

describe('AdminAnswerTypes', () => {
  beforeEach(() => {
    post.mockReset();
    patch.mockReset();
    del.mockReset();
  });
  afterEach(cleanup);

  it('lista as opções de cada tipo e diz quantas perguntas usam', () => {
    renderTypes();
    expect(screen.getByText('Usado por 1 pergunta')).toBeTruthy();
    expect(screen.getByText('Nenhuma pergunta usa este tipo')).toBeTruthy();
    expect(screen.getByText('Péssimo').closest('.chip')!.className).toContain('chip--negative');
    // tipo em uso não pode ser apagado
    expect(
      (screen.getByRole('button', { name: 'Apagar tipo "Ótimo a Péssimo"' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('cria um tipo novo com opções, pontuação e "indica problema"', async () => {
    const created: AnswerType = {
      id: 't-temp',
      code: 'temperatura',
      name: 'Temperatura',
      position: 30,
      options: [],
    };
    post.mockResolvedValue(created);
    const { onChange } = renderTypes();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Novo tipo de resposta' }));
    await user.type(screen.getByLabelText('Nome'), 'Temperatura');
    await user.type(screen.getByLabelText('Texto da opção 1'), 'Adequada');
    await user.type(screen.getByLabelText('Pontuação da opção 1'), '1');
    await user.type(screen.getByLabelText('Texto da opção 2'), 'Fria');
    await user.type(screen.getByLabelText('Pontuação da opção 2'), '0');
    const form = screen.getByRole('heading', { name: 'Novo tipo de resposta' }).closest('form')!;
    await user.click(within(form).getAllByLabelText('Indica problema')[1]);
    await user.click(screen.getByRole('button', { name: 'Criar tipo' }));

    expect(post).toHaveBeenCalledWith('/answer-types', {
      name: 'Temperatura',
      options: [
        { label: 'Adequada', score: 1, negative: false },
        { label: 'Fria', score: 0, negative: true },
      ],
    });
    expect(onChange).toHaveBeenCalledWith([ESCALA, SIM_NAO, created]);
  });

  it('valida antes de enviar: opção sem pontuação não cria', async () => {
    renderTypes();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Novo tipo de resposta' }));
    await user.type(screen.getByLabelText('Nome'), 'Temperatura');
    await user.type(screen.getByLabelText('Texto da opção 1'), 'Adequada');
    await user.type(screen.getByLabelText('Texto da opção 2'), 'Fria');
    await user.click(screen.getByRole('button', { name: 'Criar tipo' }));

    expect((await screen.findByRole('alert')).textContent).toContain('pontuação de "Adequada"');
    expect(post).not.toHaveBeenCalled();
  });

  it('editar um tipo salva só o que mudou e recarrega as perguntas', async () => {
    const renamed: AnswerType = {
      ...SIM_NAO,
      options: [SIM_NAO.options[0], { ...SIM_NAO.options[1], label: 'Não houve' }],
    };
    patch.mockResolvedValue(renamed);
    const { onChange, onTypesChanged } = renderTypes();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Editar tipo "Sim / Não"' }));
    const input = screen.getByLabelText('Texto da opção 2') as HTMLInputElement;
    expect(input.value).toBe('Não');
    await user.clear(input);
    await user.type(input, 'Não houve');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith('/answer-types/options/nao', { label: 'Não houve' });
    expect(onChange).toHaveBeenCalledWith([ESCALA, renamed]);
    expect(onTypesChanged).toHaveBeenCalled();
  });

  // O pai guarda os tipos no estado (como o painel): depois de salvar, o
  // cartão recebe o tipo novo — preciso para o "Salvar de novo" após falha.
  function Harness() {
    const [types, setTypes] = useState<AnswerType[]>([ESCALA, SIM_NAO]);
    return (
      <AdminAnswerTypes
        answerTypes={types}
        questions={[question]}
        onChange={setTypes}
        onTypesChanged={() => {}}
      />
    );
  }

  const TALVEZ = {
    ...SIM_NAO.options[1],
    id: 'talvez',
    value: 'talvez',
    label: 'Talvez',
    score: 0.5,
    negative: false,
  };

  async function replaceNaoByTalvez(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Editar tipo "Sim / Não"' }));
    await user.click(screen.getByRole('button', { name: 'Remover opção Não' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    await user.type(screen.getByLabelText('Texto da opção 2'), 'Talvez');
    await user.type(screen.getByLabelText('Pontuação da opção 2'), '0.5');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
  }

  it('trocar uma opção de um tipo com 2 inclui a nova antes de excluir a antiga', async () => {
    // antes a exclusão ia primeiro e o servidor recusava ("pelo menos 2 opções")
    post.mockResolvedValue({ ...SIM_NAO, options: [...SIM_NAO.options, TALVEZ] });
    del.mockResolvedValue({ ...SIM_NAO, options: [SIM_NAO.options[0], TALVEZ] });
    render(<Harness />);
    const user = userEvent.setup();

    await replaceNaoByTalvez(user);

    expect(post).toHaveBeenCalledWith('/answer-types/t-sim-nao/options', {
      label: 'Talvez',
      score: 0.5,
      negative: false,
    });
    expect(del).toHaveBeenCalledWith('/answer-types/options/nao');
    expect(post.mock.invocationCallOrder[0]).toBeLessThan(del.mock.invocationCallOrder[0]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('salvar de novo depois de uma falha no meio não recria a opção já criada', async () => {
    post.mockResolvedValue({ ...SIM_NAO, options: [...SIM_NAO.options, TALVEZ] });
    del
      .mockRejectedValueOnce(new ApiError('Essa opção já foi usada em respostas', 409))
      .mockResolvedValueOnce({ ...SIM_NAO, options: [SIM_NAO.options[0], TALVEZ] });
    render(<Harness />);
    const user = userEvent.setup();

    await replaceNaoByTalvez(user);
    expect((await screen.findByRole('alert')).textContent).toContain('já foi usada');

    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(post).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledTimes(2);
    expect(patch).not.toHaveBeenCalled();
  });

  it('não deixa salvar com menos de 2 opções ativas', async () => {
    renderTypes();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Editar tipo "Sim / Não"' }));
    await user.click(screen.getAllByLabelText('Ativa')[1]);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect((await screen.findByRole('alert')).textContent).toContain('2 opções ativas');
    expect(patch).not.toHaveBeenCalled();
  });

  it('opção nova nasce ativa: a caixa "Ativa" vem marcada e travada', async () => {
    // antes dava para desmarcar, mas a opção era criada ativa do mesmo jeito
    renderTypes();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Editar tipo "Sim / Não"' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar opção' }));

    const active = screen.getAllByLabelText('Ativa') as HTMLInputElement[];
    expect(active).toHaveLength(3);
    expect(active[2].checked).toBe(true);
    expect(active[2].disabled).toBe(true);
    expect(active[0].disabled).toBe(false);
  });
});
