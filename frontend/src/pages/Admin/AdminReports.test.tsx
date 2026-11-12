// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationRow, ReportEvent, ReportTreatment } from '../../types';
import { AdminReports } from './AdminReports';

// RF08 — aba "Denúncias" como CRM: indicadores, quadro por situação, lista,
// filtros e a ficha de cada denúncia, que guia o tratamento por etapa.

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (...args: unknown[]) => get(...args),
    patch: (...args: unknown[]) => patch(...args),
  },
}));

const ME = { id: 'admin-eu', name: 'Arthur' };

function treatment(overrides: Partial<ReportTreatment> = {}): ReportTreatment {
  return {
    status: 'recebida',
    note: null,
    updatedAt: null,
    updatedByName: null,
    number: 1,
    priority: 'media',
    category: null,
    assignee: null,
    firstActionAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

function report(
  overrides: Partial<EvaluationRow> = {},
  t: Partial<ReportTreatment> = {}
): EvaluationRow {
  return {
    id: 'ev-1',
    meal_date: '2026-10-01',
    meal: 'almoco',
    comment: 'Cabelo na comida',
    comment_kind: 'denuncia',
    created_at: '2026-10-01T15:00:00Z',
    treatment: treatment(t),
    attachments: [],
    evaluation_answers: [],
    ...overrides,
  };
}

const rows: EvaluationRow[] = [
  // recebida há 13 dias: atrasada, sem responsável
  report({}, { number: 1, priority: 'urgente' }),
  report(
    { id: 'ev-2', comment: 'Bandeja suja', created_at: '2026-10-12T15:00:00Z' },
    {
      number: 2,
      status: 'em_apuracao',
      note: 'Verificando com a equipe',
      updatedAt: '2026-10-12T18:00:00Z',
      updatedByName: 'Ana',
      firstActionAt: '2026-10-12T18:00:00Z',
      assignee: { id: 'admin-ana', name: 'Ana' },
      category: 'higiene',
    }
  ),
  report(
    { id: 'ev-3', comment: 'Suco azedo' },
    {
      number: 3,
      status: 'resolvida',
      note: 'Lote trocado',
      updatedAt: '2026-10-03T10:00:00Z',
      resolvedAt: '2026-10-03T10:00:00Z',
      firstActionAt: '2026-10-02T10:00:00Z',
      category: 'qualidade',
    }
  ),
];

const events: ReportEvent[] = [
  {
    id: 'evt-1',
    kind: 'prioridade',
    from: 'media',
    to: 'urgente',
    note: null,
    actorName: 'Ana',
    createdAt: '2026-10-02T10:00:00Z',
  },
  {
    id: 'evt-2',
    kind: 'anotacao',
    from: null,
    to: null,
    note: 'Pedi as imagens da câmera do refeitório.',
    actorName: 'Ana',
    createdAt: '2026-10-02T11:00:00Z',
  },
];

function mockApi(list: EvaluationRow[] = rows) {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/evaluations?')) return Promise.resolve({ items: list, truncated: false });
    if (path === '/auth/assignees') {
      return Promise.resolve([
        { id: 'admin-ana', name: 'Ana' },
        { id: ME.id, name: ME.name },
      ]);
    }
    if (path.endsWith('/report-events')) return Promise.resolve(events);
    return Promise.reject(new Error(`rota inesperada: ${path}`));
  });
}

function column(name: RegExp) {
  return screen.getByRole('region', { name }) as HTMLElement;
}

describe('AdminReports (CRM de denúncias)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
    try {
      localStorage.clear();
    } catch {
      // jsdom sem storage: a visão padrão (quadro) vale
    }
    get.mockReset();
    patch.mockReset();
    mockApi();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('pede só denúncias e mostra indicadores e o quadro por situação', async () => {
    render(<AdminReports questions={[]} currentUser={ME} />);

    expect(await screen.findByText('DEN-0001')).toBeTruthy();
    expect(get.mock.calls[0][0]).toMatch(
      /^\/evaluations\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}&commentKind=denuncia$/
    );

    const kpis = screen.getByRole('group', { name: 'Indicadores das denúncias' });
    expect(within(kpis).getByRole('button', { name: /Atrasadas\s*1/ })).toBeTruthy();
    expect(within(kpis).getByText('100% dentro do prazo')).toBeTruthy();
    // só os três blocos: em aberto, atrasadas e resolvidas
    expect(Array.from(kpis.querySelectorAll('.stat-card__label'), (el) => el.textContent)).toEqual([
      'Em aberto',
      'Atrasadas',
      'Resolvidas',
    ]);

    // cada denúncia na coluna da sua situação
    expect(within(column(/Recebidas/)).getByText('“Cabelo na comida”')).toBeTruthy();
    expect(within(column(/Em apuração/)).getByText('“Bandeja suja”')).toBeTruthy();
    expect(within(column(/Resolvidas/)).getByText('“Suco azedo”')).toBeTruthy();
    // prazo 08/10 e hoje 14/10: 6 dias de calendário (24 h corridas davam 5)
    expect(within(column(/Recebidas/)).getByText('Atrasada há 6 dias')).toBeTruthy();
  });

  it('o KPI "Atrasadas" filtra o quadro, e "Limpar filtros" volta tudo', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: /Atrasadas/ }));
    expect(screen.queryByText('“Bandeja suja”')).toBeNull();
    expect(screen.getByText('“Cabelo na comida”')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Limpar filtros/ }));
    expect(screen.getByText('“Bandeja suja”')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2); // denúncias + admins, sem recarregar
  });

  it('busca pelo número do protocolo', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.type(screen.getByLabelText('Buscar'), '3');
    expect(screen.getByText('“Suco azedo”')).toBeTruthy();
    expect(screen.queryByText('“Cabelo na comida”')).toBeNull();
  });

  it('visão em lista abre nas que estão em aberto', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Lista' }));

    const scope = screen.getByRole('group', { name: 'Situação' });
    expect(within(scope).getByRole('button', { name: 'Em aberto (2)' })).toBeTruthy();
    expect(screen.getByText('Cabelo na comida')).toBeTruthy();
    expect(screen.queryByText('Suco azedo')).toBeNull();

    await user.click(within(scope).getByRole('button', { name: 'Resolvidas (1)' }));
    expect(screen.getByText('Suco azedo')).toBeTruthy();
  });

  it('"Iniciar apuração" no card muda a situação sem abrir a ficha', async () => {
    patch.mockResolvedValue(treatment({ number: 1, priority: 'urgente', status: 'em_apuracao' }));
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(within(column(/Recebidas/)).getByRole('button', { name: 'Iniciar apuração' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/treatment', { status: 'em_apuracao' });
    expect(await within(column(/Em apuração/)).findByText('“Cabelo na comida”')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('atalho "Sem responsável" filtra e mostra quantas estão em aberto', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    // só a DEN-0001 está aberta sem responsável (a resolvida não conta)
    const chip = screen.getByRole('button', { name: 'Sem responsável 1' });
    await user.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('“Cabelo na comida”')).toBeTruthy();
    expect(screen.queryByText('“Bandeja suja”')).toBeNull();

    await user.click(chip);
    expect(screen.getByText('“Bandeja suja”')).toBeTruthy();
  });

  it('"Mais filtros" guarda período, prioridade, categoria e refeição', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    expect(screen.queryByLabelText('Prioridade')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Mais filtros/ }));
    await user.selectOptions(screen.getByLabelText('Prioridade'), 'urgente');

    expect(screen.getByText('“Cabelo na comida”')).toBeTruthy();
    expect(screen.queryByText('“Bandeja suja”')).toBeNull();
    // recolhido, o botão continua dizendo que há um filtro valendo
    await user.click(screen.getByRole('button', { name: /Mais filtros/ }));
    expect(screen.getByRole('button', { name: 'Mais filtros 1' })).toBeTruthy();
  });

  it('"Resolver" abre a conclusão e exige descrever o que foi feito', async () => {
    patch.mockResolvedValue(
      treatment({
        number: 2,
        status: 'resolvida',
        note: 'Equipe orientada',
        resolvedAt: '2026-10-14T12:00:00Z',
      })
    );
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(within(column(/Em apuração/)).getByRole('button', { name: 'Resolver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Denúncia DEN-0002' });

    await user.click(within(dialog).getByRole('button', { name: 'Concluir denúncia' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/descreva o que foi feito/);
    expect(patch).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText('O que foi feito'), 'Equipe orientada');
    await user.click(within(dialog).getByRole('button', { name: 'Concluir denúncia' }));

    // sem resposta pública digitada, só o tratamento é gravado
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith('/evaluations/ev-2/treatment', {
      status: 'resolvida',
      note: 'Equipe orientada',
    });
    expect(await within(column(/Resolvidas/)).findByText('“Bandeja suja”')).toBeTruthy();
    expect(await within(dialog).findByText('Denúncia concluída')).toBeTruthy();
  });

  it('concluir grava junto a resposta para quem denunciou e o mural', async () => {
    patch.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith('/public-response')
          ? {
              publicResponse: 'Reforçamos a limpeza.',
              publicResponseAt: '2026-10-14T12:00:00Z',
              onMural: true,
            }
          : treatment({ number: 2, status: 'resolvida', resolvedAt: '2026-10-14T12:00:00Z' })
      )
    );
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0002' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Concluir denúncia' }));

    // o mural só libera com resposta escrita
    const mural = within(dialog).getByLabelText(/Publicar a resposta no mural/) as HTMLInputElement;
    expect(mural.disabled).toBe(true);

    await user.type(within(dialog).getByLabelText('O que foi feito'), 'Equipe orientada');
    await user.type(
      within(dialog).getByLabelText('Resposta para quem denunciou (opcional)'),
      'Reforçamos a limpeza.'
    );
    await user.click(mural);

    // o mural exige o resumo público do que foi relatado (sql/033)
    await user.click(within(dialog).getByRole('button', { name: 'Concluir denúncia' }));
    expect(
      within(dialog).getByText('Para publicar no mural, escreva o que foi relatado.')
    ).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();

    await user.type(
      within(dialog).getByLabelText('O que foi relatado (resumo público)'),
      'Balcão sujo no almoço.'
    );
    await user.click(within(dialog).getByRole('button', { name: 'Concluir denúncia' }));

    expect(patch.mock.calls).toEqual([
      ['/evaluations/ev-2/treatment', { status: 'resolvida', note: 'Equipe orientada' }],
      [
        '/evaluations/ev-2/public-response',
        { response: 'Reforçamos a limpeza.', summary: 'Balcão sujo no almoço.', mural: true },
      ],
    ]);
    expect(
      await within(dialog).findByText(/Quem denunciou já tem resposta, e ela está no mural/)
    ).toBeTruthy();
  });

  it('a ficha abre no relato, mostra a etapa e a linha do tempo', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Denúncia DEN-0001' });

    // o relato vem antes de qualquer formulário
    const headings = within(dialog)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      'O que foi relatado',
      'Fazer a triagem',
      'Classificação',
      'Resposta pública',
      'Anotações e histórico',
    ]);
    const steps = within(dialog).getByRole('list', { name: 'Etapas do tratamento' });
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toMatch(/Recebida/);

    // linha do tempo: eventos da API + o recebimento
    expect(
      await within(dialog).findByText('Pedi as imagens da câmera do refeitório.')
    ).toBeTruthy();
    expect(within(dialog).getByText('Denúncia recebida')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/evaluations/ev-1/report-events');
  });

  it('a classificação salva ao escolher, um campo por vez', async () => {
    patch.mockResolvedValue(
      treatment({ number: 1, priority: 'alta', assignee: { id: 'admin-ana', name: 'Ana' } })
    );
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Denúncia DEN-0001' });

    // só admins entram como responsáveis
    const assignee = within(dialog).getByLabelText('Responsável') as HTMLSelectElement;
    expect([...assignee.options].map((o) => o.textContent)).toEqual([
      'Ninguém',
      'Ana',
      'Arthur (eu)',
    ]);

    await user.selectOptions(within(dialog).getByLabelText('Prioridade'), 'alta');
    expect(patch).toHaveBeenLastCalledWith('/evaluations/ev-1/treatment', { priority: 'alta' });
    expect(await within(dialog).findByText('Salvo.')).toBeTruthy();

    await user.selectOptions(assignee, 'admin-ana');
    expect(patch).toHaveBeenLastCalledWith('/evaluations/ev-1/treatment', {
      assigneeId: 'admin-ana',
    });
    expect(patch).toHaveBeenCalledTimes(2);
    // não existe mais um "Salvar alterações" para esquecer de clicar
    expect(within(dialog).queryByRole('button', { name: 'Salvar alterações' })).toBeNull();
    // recarrega a linha do tempo depois de cada gravação
    await within(dialog).findByText('Salvo.');
    expect(get.mock.calls.filter(([p]) => p === '/evaluations/ev-1/report-events')).toHaveLength(3);
  });

  it('se a gravação falha, o seletor volta ao valor que está valendo', async () => {
    patch.mockRejectedValue(new Error('sem rede'));
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog');
    const priority = within(dialog).getByLabelText('Prioridade') as HTMLSelectElement;
    await user.selectOptions(priority, 'baixa');

    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/Não foi possível/);
    expect(priority.value).toBe('urgente');
  });

  it('"Assumir e iniciar apuração" designa quem está logado em um clique', async () => {
    patch.mockResolvedValue(
      treatment({ number: 1, status: 'em_apuracao', assignee: { id: ME.id, name: ME.name } })
    );
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Assumir e iniciar apuração/ }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/treatment', {
      assigneeId: ME.id,
      status: 'em_apuracao',
    });
    // a ficha passa para a etapa seguinte
    expect(await within(dialog).findByText('Apurar e concluir')).toBeTruthy();
    expect(within(dialog).getByText(/Em apuração com você/)).toBeTruthy();
  });

  it('denúncia que já tem responsável inicia a apuração sem trocar de dono', async () => {
    mockApi([report({}, { number: 1, assignee: { id: 'admin-ana', name: 'Ana' } })]);
    patch.mockResolvedValue(
      treatment({ number: 1, status: 'em_apuracao', assignee: { id: 'admin-ana', name: 'Ana' } })
    );
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Iniciar apuração' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/treatment', { status: 'em_apuracao' });
  });

  it('a anotação é registrada sozinha e não some quando outra ação é feita', async () => {
    patch.mockResolvedValue(
      treatment({ number: 1, status: 'em_apuracao', assignee: { id: ME.id, name: ME.name } })
    );
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog');
    const note = within(dialog).getByLabelText('Nova anotação') as HTMLTextAreaElement;
    await user.type(note, 'Liguei para a empresa');
    await user.click(within(dialog).getByRole('button', { name: /Assumir e iniciar apuração/ }));

    // assumir não leva (nem apaga) o texto que ainda está sendo escrito
    expect(patch).toHaveBeenCalledTimes(1);
    await within(dialog).findByText('Apurar e concluir');
    expect(note.value).toBe('Liguei para a empresa');

    await user.click(within(dialog).getByRole('button', { name: 'Adicionar anotação' }));
    expect(patch).toHaveBeenLastCalledWith('/evaluations/ev-1/treatment', {
      note: 'Liguei para a empresa',
    });
    expect(await within(dialog).findByText('Anotação registrada.')).toBeTruthy();
    expect(note.value).toBe('');
  });

  it('denúncia resolvida pode ser reaberta', async () => {
    patch.mockResolvedValue(treatment({ number: 3, status: 'em_apuracao' }));
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0003' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Quem denunciou ainda não tem resposta/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir denúncia' }));

    expect(patch).toHaveBeenCalledWith('/evaluations/ev-3/treatment', { status: 'em_apuracao' });
  });

  it('a ficha abre pelo relato e sugere a categoria a partir do texto', async () => {
    patch.mockResolvedValue(treatment({ number: 1, category: 'corpo_estranho' }));
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Denúncia DEN-0001' });

    // o relato vem antes do próximo passo e da classificação
    const headings = within(dialog)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(headings[0]).toBe('O que foi relatado');
    expect(headings).toContain('Classificação');
    // prazo pelo calendário: venceu 08/10, hoje é 14/10
    expect(within(dialog).getByText('Atrasada há 6 dias')).toBeTruthy();
    expect(within(dialog).getByText(/prazo era 08\/10\/2026/)).toBeTruthy();

    // "Cabelo na comida" → corpo estranho, em um clique (grava na hora)
    await user.click(
      within(dialog).getByRole('button', { name: /Usar sugestão: Corpo estranho na comida/ })
    );
    expect((within(dialog).getByLabelText('Categoria') as HTMLSelectElement).value).toBe(
      'corpo_estranho'
    );
    expect(patch).toHaveBeenCalledWith('/evaluations/ev-1/treatment', {
      category: 'corpo_estranho',
    });
  });

  it('fechar com anotação não salva pergunta antes de descartar', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Nova anotação'), 'Falei com a cozinha');

    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    // continua aberta, com o aviso no rodapé
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(within(dialog).getByText(/Há alterações não salvas/)).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Continuar editando' }));
    expect((within(dialog).getByLabelText('Nova anotação') as HTMLTextAreaElement).value).toBe(
      'Falei com a cozinha'
    );

    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await user.click(within(dialog).getByRole('button', { name: 'Descartar e fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(patch).not.toHaveBeenCalled();
  });

  it('sem nada digitado, "Fechar" fecha direto', async () => {
    const user = userEvent.setup();
    render(<AdminReports questions={[]} currentUser={ME} />);
    await screen.findByText('DEN-0001');

    await user.click(screen.getByRole('button', { name: 'Abrir denúncia DEN-0001' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sem denúncias no período mostra o estado vazio', async () => {
    mockApi([]);
    render(<AdminReports questions={[]} currentUser={ME} />);

    expect(await screen.findByText('Nenhuma denúncia no período')).toBeTruthy();
  });
});
