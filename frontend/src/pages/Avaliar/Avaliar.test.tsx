// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import type { EvaluationForm, MenuEntry } from '../../types';
import { AvaliarPage } from '.';

// RF05–RF08, RF14 — fluxo da avaliação por dimensões: escolher a refeição,
// ver o cardápio dela, responder em botões e, em resposta negativa,
// informar o que aconteceu.

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
  },
}));

const TODAY = '2026-09-30'; // quarta-feira

const form: EvaluationForm = {
  today: TODAY,
  retroDays: 3,
  questions: [
    {
      id: 'q-comida',
      code: 'comida',
      dimension: 'Comida',
      prompt: 'Como estava a comida?',
      kind: 'escala',
      negative_answer: null,
      required: false,
      position: 10,
      active: true,
      reasons: [
        { id: 'r-fria', question_id: 'q-comida', label: 'Comida fria', position: 10, active: true },
        { id: 'r-sabor', question_id: 'q-comida', label: 'Sabor', position: 20, active: true },
      ],
    },
    {
      id: 'q-cardapio',
      code: 'cardapio',
      dimension: 'Cardápio',
      prompt: 'Estava de acordo com o cardápio?',
      kind: 'sim_nao',
      negative_answer: 'nao',
      required: false,
      position: 20,
      active: true,
      reasons: [
        {
          id: 'r-faltou',
          question_id: 'q-cardapio',
          label: 'Faltou algum item',
          position: 10,
          active: true,
        },
      ],
    },
    {
      id: 'q-geral',
      code: 'experiencia_geral',
      dimension: 'Experiência geral',
      prompt: 'Como foi sua experiência?',
      kind: 'escala',
      negative_answer: null,
      required: true,
      position: 30,
      active: true,
      reasons: [],
    },
  ],
};

const menu: MenuEntry[] = [
  {
    id: 'm1',
    date: TODAY,
    meal: 'almoco',
    main_dish: 'Frango grelhado',
    sides: null,
    dessert: null,
    nutrition_info: null,
    created_by_id: null,
    updated_at: '2026-09-30T10:00:00Z',
  },
];

function group(name: RegExp) {
  return screen.getByRole('group', { name });
}

describe('AvaliarPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 30, 13, 0)); // quarta, 13h
    get.mockReset();
    post.mockReset();
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/evaluations/form') ? form : menu)
    );
    post.mockResolvedValue({ id: 'nova' });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('sugere as refeições mais prováveis e mostra o cardápio da escolhida', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);

    const refeicoes = await screen.findByRole('group', { name: /Qual refeição/ });
    const options = within(refeicoes)
      .getAllByRole('radio')
      .map((r) => r.closest('label')?.textContent);
    expect(options).toEqual([
      'Hoje – Almoço',
      'Hoje – Café da manhã',
      'Ontem – Jantar',
      'Ontem – Almoço',
      'Outra refeição recente',
    ]);

    await user.click(screen.getByLabelText('Hoje – Almoço'));
    expect(await screen.findByText('Frango grelhado')).toBeTruthy();
  });

  it('Ruim abre "O que aconteceu?" e exige motivo antes de enviar', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await screen.findByRole('group', { name: /Qual refeição/ });

    expect(screen.queryByText('O que aconteceu?')).toBeNull();

    await user.click(screen.getByLabelText('Hoje – Almoço'));
    await user.click(within(group(/Como estava a comida/)).getByLabelText('Ruim'));
    await user.click(within(group(/Como foi sua experiência/)).getByLabelText('Bom'));
    expect(screen.getByText('O que aconteceu?')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Enviar avaliação' }));
    expect(await screen.findByText('Marque pelo menos uma opção.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();

    await user.click(screen.getByLabelText('Comida fria'));
    await user.click(screen.getByLabelText('Sabor'));
    await user.type(screen.getByLabelText(/contar um pouco mais/), 'arroz gelado');
    await user.click(screen.getByRole('button', { name: 'Enviar avaliação' }));

    expect(await screen.findByText(/Avaliação enviada/)).toBeTruthy();
    const [path, body] = post.mock.calls[0];
    expect(path).toBe('/evaluations');
    expect(body).toMatchObject({
      mealDate: TODAY,
      meal: 'almoco',
      answers: [
        {
          questionId: 'q-comida',
          value: 'ruim',
          reasonIds: ['r-fria', 'r-sabor'],
          detail: 'arroz gelado',
        },
        { questionId: 'q-geral', value: 'bom', reasonIds: [] },
      ],
    });
    expect(typeof body.deviceId).toBe('string');
  });

  it('Sim/Não: só o "Não" abre os motivos; voltar para "Sim" limpa', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await screen.findByRole('group', { name: /Qual refeição/ });

    const cardapio = group(/de acordo com o cardápio/);
    await user.click(within(cardapio).getByLabelText('Sim'));
    expect(screen.queryByText('O que aconteceu?')).toBeNull();

    await user.click(within(cardapio).getByLabelText('Não'));
    await user.click(screen.getByLabelText('Faltou algum item'));
    await user.click(within(cardapio).getByLabelText('Sim'));
    expect(screen.queryByLabelText('Faltou algum item')).toBeNull();
  });

  it('exige refeição e pergunta obrigatória', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await screen.findByRole('group', { name: /Qual refeição/ });

    await user.click(screen.getByRole('button', { name: 'Enviar avaliação' }));

    expect(await screen.findByText('Escolha a refeição que você quer avaliar.')).toBeTruthy();
    expect(screen.getByText('Responda esta pergunta.')).toBeTruthy();
    expect(screen.getByText(/Faltam 2 itens/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('avaliação repetida mostra a mensagem do servidor', async () => {
    post.mockRejectedValue(new ApiError('Você já avaliou esta refeição. Obrigado!', 409));
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await screen.findByRole('group', { name: /Qual refeição/ });

    await user.click(screen.getByLabelText('Hoje – Almoço'));
    await user.click(within(group(/Como foi sua experiência/)).getByLabelText('Ótimo'));
    await user.click(screen.getByRole('button', { name: 'Enviar avaliação' }));

    expect(await screen.findByText('Você já avaliou esta refeição. Obrigado!')).toBeTruthy();
  });

  it('avisa que o comentário não substitui a Ouvidoria', async () => {
    render(<AvaliarPage />);
    const link = await screen.findByRole('link', { name: 'Ouvidoria da UFSC' });
    expect(link.getAttribute('href')).toBe('https://ouvidoria.ufsc.br');
  });
});
