// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import type { EvaluationForm, MenuEntry } from '../../types';
import { AvaliarPage } from '.';
import { ESCALA, SIM_NAO } from '../../test-utils/answerTypes';

// RF05–RF08, RF14 — fluxo da avaliação por dimensões: escolher a refeição,
// ver o cardápio dela, responder em botões e, em resposta negativa,
// informar o que aconteceu.

const get = vi.fn();
const post = vi.fn();

// Canvas não existe no jsdom: o preparo da imagem é simulado; o tipo de
// aparelho (toque ou mouse) é controlado por teste.
const touch = vi.hoisted(() => ({ value: true }));
vi.mock('../../lib/images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/images')>()),
  hasTouchScreen: () => touch.value,
  prepareImage: async (file: File) => ({
    id: file.name,
    dataUrl: `data:image/jpeg;base64,${btoa(file.name)}`,
    bytes: 100,
  }),
  captureFrame: async () => new File(['webcam'], 'webcam.jpg', { type: 'image/jpeg' }),
}));

// Webcam do computador (getUserMedia) — não existe no jsdom; cada teste que
// precisa instala a sua e o afterEach remove.
function installWebcam(getUserMedia: () => Promise<unknown>) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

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
      indicator_id: 'ind-Comida',
      prompt: 'Como estava a comida?',
      answer_type_id: ESCALA.id,
      answer_type: ESCALA,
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
      indicator_id: 'ind-Cardápio',
      prompt: 'Estava de acordo com o cardápio?',
      answer_type_id: SIM_NAO.id,
      answer_type: SIM_NAO,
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
      indicator_id: 'ind-Experiência geral',
      prompt: 'Como foi sua experiência?',
      answer_type_id: ESCALA.id,
      answer_type: ESCALA,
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
    garnish: null,
    salads: null,
    dessert: null,
    item_flags: null,
    fixed_items: null,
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
      Promise.resolve(
        path.startsWith('/evaluations/form')
          ? form
          : path === '/evaluations/improvements'
            ? []
            : menu
      )
    );
    post.mockResolvedValue({ id: 'nova' });
    touch.value = true;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete (navigator as { mediaDevices?: unknown }).mediaDevices;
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

  it('aba Respostas públicas mostra o mural e o acompanhamento, sem perder o formulário', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);

    await user.click(await screen.findByLabelText('Hoje – Almoço'));
    await user.click(screen.getByRole('button', { name: /Respostas públicas/ }));
    expect(screen.queryByRole('group', { name: /Qual refeição/ })).toBeNull();
    expect(await screen.findByText(/Ainda não há respostas publicadas/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Acompanhar uma denúncia' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Avaliar' }));
    expect(screen.getByLabelText<HTMLInputElement>('Hoje – Almoço').checked).toBe(true);
  });

  it('aberto pelo QR code (?refeicao=), já vem com a refeição marcada', async () => {
    render(<AvaliarPage initialMeal="agora" />);

    const refeicoes = await screen.findByRole('group', { name: /Qual refeição/ });
    expect(within(refeicoes).getByLabelText<HTMLInputElement>('Hoje – Almoço').checked).toBe(true);
    expect(await screen.findByText('Frango grelhado')).toBeTruthy();
  });

  it('QR da fila do jantar lido no almoço marca o jantar de ontem', async () => {
    render(<AvaliarPage initialMeal="jantar" />);

    const refeicoes = await screen.findByRole('group', { name: /Qual refeição/ });
    expect(within(refeicoes).getByLabelText<HTMLInputElement>('Ontem – Jantar').checked).toBe(true);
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
          optionId: 'ruim',
          reasonIds: ['r-fria', 'r-sabor'],
          detail: 'arroz gelado',
        },
        { questionId: 'q-geral', optionId: 'bom', reasonIds: [] },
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

  async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('group', { name: /Qual refeição/ });
    await user.click(screen.getByLabelText('Hoje – Almoço'));
    await user.click(within(group(/Como foi sua experiência/)).getByLabelText('Regular'));
  }

  it('denúncia enviada mostra o código de acompanhamento e guarda neste aparelho', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({ id: 'nova', trackingCode: 'K7Q2-MX9P-4T0B' });
    render(<AvaliarPage />);
    await fillRequired(user);

    await user.click(screen.getByLabelText('Denúncia'));
    await user.type(screen.getByLabelText(/Descreva a denúncia/), 'Barata perto do buffet');
    await user.click(screen.getByRole('button', { name: 'Enviar avaliação e denúncia' }));

    expect(await screen.findByText('Código para acompanhar a denúncia')).toBeTruthy();
    expect(screen.getAllByText('K7Q2-MX9P-4T0B').length).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem('ru-sistema:denuncias') ?? '[]')).toEqual([
      'K7Q2-MX9P-4T0B',
    ]);
  });

  it('denúncia exige descrição e vai com o tipo "denuncia" e as fotos', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await fillRequired(user);

    await user.click(screen.getByLabelText('Denúncia'));
    await user.click(screen.getByRole('button', { name: 'Enviar avaliação e denúncia' }));
    expect(
      await screen.findByText('Descreva a denúncia com pelo menos 10 caracteres.')
    ).toBeTruthy();
    expect(post).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Descreva a denúncia/), 'Barata perto do buffet');
    await user.upload(screen.getByLabelText(/Escolher da galeria/), [
      new File(['a'], 'mesa.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'buffet.jpg', { type: 'image/jpeg' }),
    ]);
    expect(await screen.findByAltText('Imagem 2 anexada')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Remover imagem 1' }));
    expect(screen.queryByAltText('Imagem 2 anexada')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Enviar avaliação e denúncia' }));
    expect(await screen.findByText(/Avaliação e denúncia enviadas/)).toBeTruthy();
    expect(post.mock.calls[0][1]).toMatchObject({
      comment: 'Barata perto do buffet',
      commentKind: 'denuncia',
      attachments: [{ data: `data:image/jpeg;base64,${btoa('buffet.jpg')}` }],
    });
  });

  it('no máximo 3 fotos', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await fillRequired(user);

    const files = ['1', '2', '3', '4'].map(
      (n) => new File([n], `${n}.jpg`, { type: 'image/jpeg' })
    );
    await user.upload(screen.getByLabelText(/Escolher da galeria/), files);

    expect(await screen.findByText('Você pode anexar no máximo 3 imagens.')).toBeTruthy();
    expect(screen.getAllByAltText(/anexada/)).toHaveLength(3);
    expect((screen.getByLabelText(/Escolher da galeria/) as HTMLInputElement).disabled).toBe(true);
  });

  it('celular/tablet: "Tirar foto" abre a câmera traseira e há "Escolher da galeria"', async () => {
    render(<AvaliarPage />);
    const camera = (await screen.findByLabelText(/Tirar foto/)) as HTMLInputElement;
    expect(camera.getAttribute('capture')).toBe('environment');
    expect(camera.accept).toBe('image/*');

    const gallery = screen.getByLabelText(/Escolher da galeria/) as HTMLInputElement;
    expect(gallery.hasAttribute('capture')).toBe(false);
    expect(gallery.multiple).toBe(true);
  });

  it('computador sem webcam: sem "Tirar foto"; escolher vários arquivos ou arrastar e soltar', async () => {
    touch.value = false;
    render(<AvaliarPage />);
    const picker = (await screen.findByLabelText(/Escolher imagens/)) as HTMLInputElement;
    expect(picker.multiple).toBe(true);
    expect(screen.queryByRole('button', { name: /Tirar foto/ })).toBeNull();
    expect(screen.getByText('ou arraste as imagens para cá')).toBeTruthy();
  });

  it('computador com webcam: "Tirar foto" abre a câmera, captura e desliga a câmera', async () => {
    touch.value = false;
    const stop = vi.fn();
    installWebcam(() => Promise.resolve({ getTracks: () => [{ stop }] }));
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await fillRequired(user);

    await user.click(screen.getByRole('button', { name: /Tirar foto/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Tirar foto' });
    const capturar = within(dialog).getByRole('button', { name: 'Capturar' });
    expect((capturar as HTMLButtonElement).disabled).toBe(true);

    fireEvent.loadedMetadata(within(dialog).getByLabelText('Prévia da câmera'));
    expect((capturar as HTMLButtonElement).disabled).toBe(false);
    await user.click(capturar);

    expect(await screen.findByAltText('Imagem 1 anexada')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stop).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Enviar avaliação' }));
    await screen.findByText(/Avaliação enviada/);
    expect(post.mock.calls[0][1]).toMatchObject({
      attachments: [{ data: `data:image/jpeg;base64,${btoa('webcam.jpg')}` }],
    });
  });

  it('computador com webcam: sem permissão, orienta a liberar a câmera ou escolher imagem', async () => {
    touch.value = false;
    installWebcam(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await screen.findByRole('group', { name: /Qual refeição/ });

    await user.click(screen.getByRole('button', { name: /Tirar foto/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Tirar foto' });
    expect(await within(dialog).findByRole('alert')).toHaveProperty(
      'textContent',
      'O navegador não liberou a câmera. Permita o acesso à câmera para este site ou escolha uma imagem salva.'
    );
    expect(within(dialog).queryByRole('button', { name: 'Capturar' })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('comentário comum continua opcional e vai como "comentario"', async () => {
    const user = userEvent.setup();
    render(<AvaliarPage />);
    await fillRequired(user);
    await user.type(screen.getByLabelText(/Seu comentário/), 'Comida boa hoje');
    await user.click(screen.getByRole('button', { name: 'Enviar avaliação' }));

    await screen.findByText(/Avaliação enviada/);
    expect(post.mock.calls[0][1]).toMatchObject({
      comment: 'Comida boa hoje',
      commentKind: 'comentario',
      attachments: [],
    });
  });
});
