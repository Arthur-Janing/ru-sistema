import { describe, expect, it } from 'vitest';
import { AnswerType, EvaluationRow, Question } from '../types/evaluation';
import {
  buildReport,
  correlation,
  filterEvaluations,
  validateSubmission,
  weekStartOf,
} from './evaluation-rules';

// Regras da avaliação por dimensões (RF05–RF09, RF11, RF14) — funções puras,
// testadas sem Supabase.

// Tipos de resposta como o admin cadastra (sql/018); ids iguais aos códigos
// para as asserções ficarem legíveis.
function option(typeId: string, value: string, label: string, score: number, negative = false) {
  return {
    id: value,
    answer_type_id: typeId,
    value,
    label,
    score,
    negative,
    position: 0,
    active: true,
  };
}

const ESCALA: AnswerType = {
  id: 't-escala',
  code: 'escala',
  name: 'Ótimo a Péssimo',
  position: 10,
  options: [
    option('t-escala', 'otimo', 'Ótimo', 5),
    option('t-escala', 'bom', 'Bom', 4),
    option('t-escala', 'regular', 'Regular', 3),
    option('t-escala', 'ruim', 'Ruim', 2, true),
    option('t-escala', 'pessimo', 'Péssimo', 1, true),
  ],
};

const SIM_NAO: AnswerType = {
  id: 't-sim-nao',
  code: 'sim_nao',
  name: 'Sim / Não',
  position: 20,
  options: [option('t-sim-nao', 'sim', 'Sim', 1), option('t-sim-nao', 'nao', 'Não', 0, true)],
};

function question(overrides: Partial<Question> & Pick<Question, 'id'>): Question {
  return {
    code: overrides.id,
    dimension: overrides.id,
    prompt: `${overrides.id}?`,
    answer_type_id: ESCALA.id,
    answer_type: ESCALA,
    required: false,
    position: 0,
    active: true,
    reasons: [],
    ...overrides,
  };
}

const comida = question({
  id: 'comida',
  dimension: 'Comida',
  reasons: [
    { id: 'fria', question_id: 'comida', label: 'Comida fria', position: 10, active: true },
    { id: 'sabor', question_id: 'comida', label: 'Sabor', position: 20, active: true },
  ],
});
const cardapio = question({
  id: 'cardapio',
  dimension: 'Cardápio',
  answer_type_id: SIM_NAO.id,
  answer_type: SIM_NAO,
  reasons: [
    { id: 'faltou', question_id: 'cardapio', label: 'Faltou item', position: 10, active: true },
  ],
});
const geral = question({ id: 'geral', dimension: 'Experiência geral', required: true });

const ctx = { questions: [comida, cardapio, geral], today: '2026-09-28', retroDays: 3 };

function body(overrides: object = {}) {
  return {
    mealDate: '2026-09-28',
    meal: 'almoco',
    deviceId: 'aparelho-123456',
    answers: [{ questionId: 'geral', optionId: 'bom' }],
    ...overrides,
  };
}

describe('validateSubmission', () => {
  it('aceita uma avaliação só com a pergunta obrigatória', () => {
    const result = validateSubmission(body(), ctx);
    expect(result).toMatchObject({ ok: true, value: { meal: 'almoco', comment: null } });
  });

  it('separa a refeição avaliada do momento da resposta: aceita até retroDays atrás', () => {
    expect(validateSubmission(body({ mealDate: '2026-09-25' }), ctx).ok).toBe(true);
    expect(validateSubmission(body({ mealDate: '2026-09-24' }), ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/últimos 3 dia/),
    });
    expect(validateSubmission(body({ mealDate: '2026-09-29' }), ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/futura/),
    });
  });

  it('exige a pergunta obrigatória', () => {
    const result = validateSubmission(
      body({ answers: [{ questionId: 'comida', optionId: 'otimo' }] }),
      ctx
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Experiência geral/) });
  });

  it('Ruim/Péssimo exige pelo menos um motivo', () => {
    const semMotivo = body({
      answers: [
        { questionId: 'geral', optionId: 'bom' },
        { questionId: 'comida', optionId: 'pessimo' },
      ],
    });
    expect(validateSubmission(semMotivo, ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/O que aconteceu|Informe o que aconteceu em "Comida"/),
    });

    const comMotivos = body({
      answers: [
        { questionId: 'geral', optionId: 'bom' },
        {
          questionId: 'comida',
          optionId: 'ruim',
          reasonIds: ['fria', 'sabor'],
          detail: '  gelada ',
        },
      ],
    });
    const result = validateSubmission(comMotivos, ctx);
    expect(result.ok && result.value.answers[1]).toEqual({
      question_id: 'comida',
      option_id: 'ruim',
      reason_ids: ['fria', 'sabor'],
      detail: 'gelada',
    });
  });

  it('Sim/Não: só a resposta negativa configurada abre os motivos', () => {
    const nao = body({
      answers: [
        { questionId: 'geral', optionId: 'bom' },
        { questionId: 'cardapio', optionId: 'nao' },
      ],
    });
    expect(validateSubmission(nao, ctx).ok).toBe(false);

    const sim = body({
      answers: [
        { questionId: 'geral', optionId: 'bom' },
        { questionId: 'cardapio', optionId: 'sim', reasonIds: ['faltou'], detail: 'ignorado' },
      ],
    });
    const result = validateSubmission(sim, ctx);
    // resposta positiva: motivos e detalhe são descartados
    expect(result.ok && result.value.answers[1]).toMatchObject({ reason_ids: [], detail: null });
  });

  it('recusa valor incompatível com o tipo, motivo de outra pergunta e pergunta desconhecida', () => {
    const cases = [
      [{ questionId: 'cardapio', optionId: 'otimo' }],
      [{ questionId: 'comida', optionId: 'sim' }],
      [{ questionId: 'comida', optionId: 'ruim', reasonIds: ['faltou'] }],
      [{ questionId: 'inexistente', optionId: 'bom' }],
    ];
    for (const extra of cases) {
      const result = validateSubmission(
        body({ answers: [{ questionId: 'geral', optionId: 'bom' }, ...extra] }),
        ctx
      );
      expect(result.ok, JSON.stringify(extra)).toBe(false);
    }
  });

  it('texto final: comentário por padrão, denúncia exige descrição, nada sem texto', () => {
    expect(validateSubmission(body(), ctx)).toMatchObject({
      ok: true,
      value: { comment: null, commentKind: null, attachments: [] },
    });
    expect(validateSubmission(body({ comment: 'Muito bom!' }), ctx)).toMatchObject({
      ok: true,
      value: { commentKind: 'comentario' },
    });
    expect(
      validateSubmission(
        body({ comment: 'Barata perto do buffet de saladas', commentKind: 'denuncia' }),
        ctx
      )
    ).toMatchObject({ ok: true, value: { commentKind: 'denuncia' } });

    expect(
      validateSubmission(body({ comment: 'ruim', commentKind: 'denuncia' }), ctx)
    ).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Descreva a denúncia/),
    });
    expect(validateSubmission(body({ commentKind: 'reclamacao' }), ctx).ok).toBe(false);
  });

  it('denúncia com imagem: valida os anexos junto', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
    const ok = validateSubmission(
      body({
        comment: 'Mesa com restos de comida',
        commentKind: 'denuncia',
        attachments: [{ data: jpeg }],
      }),
      ctx
    );
    expect(ok.ok && ok.value.attachments.map((a) => a.contentType)).toEqual(['image/jpeg']);

    const pdf = Buffer.from('%PDF-1.7').toString('base64');
    expect(
      validateSubmission(
        body({
          comment: 'Mesa suja demais',
          commentKind: 'denuncia',
          attachments: [{ data: pdf }],
        }),
        ctx
      ).ok
    ).toBe(false);
  });

  it('recusa pergunta repetida, deviceId ausente e comentário longo demais', () => {
    expect(
      validateSubmission(
        body({
          answers: [
            { questionId: 'geral', optionId: 'bom' },
            { questionId: 'geral', optionId: 'ruim' },
          ],
        }),
        ctx
      ).ok
    ).toBe(false);
    expect(validateSubmission(body({ deviceId: undefined }), ctx).ok).toBe(false);
    expect(validateSubmission(body({ comment: 'x'.repeat(1001) }), ctx).ok).toBe(false);
  });
});

function row(overrides: Partial<EvaluationRow>): EvaluationRow {
  return {
    id: 'e',
    meal_date: '2026-09-10',
    meal: 'almoco',
    comment: null,
    comment_kind: null,
    created_at: '2026-09-10T15:00:00Z',
    evaluation_answers: [],
    ...overrides,
  };
}

// Resposta como vem do banco: option_id + a opção embutida (a que valia
// quando a pessoa respondeu)
function answer(question_id: string, value: string, reasons: string[] = []) {
  const o = [...ESCALA.options, ...SIM_NAO.options].find((x) => x.id === value)!;
  return {
    question_id,
    option_id: value,
    detail: null,
    option: { id: o.id, value: o.value, label: o.label, score: o.score, negative: o.negative },
    evaluation_answer_reasons: reasons.map((reason_id) => ({ reason_id })),
  };
}

const rows = [
  row({
    id: 'e1',
    comment: 'Muito bom',
    comment_kind: 'denuncia',
    evaluation_answers: [answer('comida', 'otimo'), answer('cardapio', 'sim')],
  }),
  row({
    id: 'e2',
    evaluation_answers: [answer('comida', 'ruim', ['fria']), answer('cardapio', 'nao', ['faltou'])],
  }),
  row({
    id: 'e3',
    meal_date: '2026-09-11',
    evaluation_answers: [answer('comida', 'pessimo', ['fria', 'sabor'])],
  }),
];

describe('buildReport', () => {
  const report = buildReport(rows, [comida, cardapio, geral], {
    from: '2026-09-01',
    to: '2026-09-30',
  });

  it('conta avaliações e comentários', () => {
    expect(report.totalEvaluations).toBe(3);
    expect(report.withComment).toBe(1);
    expect(report.reports).toBe(1);
  });

  it('agrega por pergunta: contagem, média e negativas', () => {
    const c = report.questions.find((q) => q.id === 'comida')!;
    expect(c.answered).toBe(3);
    expect(c.counts).toEqual({ otimo: 1, ruim: 1, pessimo: 1 });
    expect(c.average).toBe(2.67); // (5 + 2 + 1) / 3
    expect(c.negatives).toBe(2);
  });

  it('recorrência de motivos, do mais frequente para o menos', () => {
    const c = report.questions.find((q) => q.id === 'comida')!;
    expect(c.reasons).toEqual([
      { id: 'fria', label: 'Comida fria', count: 2 },
      { id: 'sabor', label: 'Sabor', count: 1 },
    ]);
  });

  it('Sim/Não: média é a fração de respostas não negativas', () => {
    const c = report.questions.find((q) => q.id === 'cardapio')!;
    expect(c.average).toBe(0.5);
    expect(c.negatives).toBe(1);
  });

  it('série diária com a média de cada pergunta e o índice do dia', () => {
    // e1: Ótimo (100) + Sim (100) = 100; e2: Ruim (25) + Não (0) = 12,5; e3: Péssimo = 0
    expect(report.daily).toEqual([
      {
        date: '2026-09-10',
        evaluations: 2,
        index: 56.3,
        averages: { comida: 3.5, cardapio: 0.5 },
      },
      { date: '2026-09-11', evaluations: 1, index: 0, averages: { comida: 1 } },
    ]);
  });

  it('score 0–100 e satisfeitos por pergunta', () => {
    const c = report.questions.find((q) => q.id === 'comida')!;
    expect(c.score).toBe(41.8); // média 2,67 → (2,67 − 1) / 4
    expect(c.positives).toBe(1);
    const card = report.questions.find((q) => q.id === 'cardapio')!;
    expect(card.score).toBe(50);
    expect(card.positives).toBe(1);
  });

  it('índice de satisfação do período: média dos índices das avaliações, com meta', () => {
    expect(report.index).toEqual({ score: 37.5, target: 75, sampleSize: 3 });
    const r = buildReport(rows, [comida], { from: '2026-09-01', to: '2026-09-30' }, [], {
      target: 80,
    });
    expect(r.index.target).toBe(80);
  });

  it('série semanal (segunda a domingo)', () => {
    expect(weekStartOf('2026-09-13')).toBe('2026-09-07'); // domingo → segunda anterior
    expect(weekStartOf('2026-09-07')).toBe('2026-09-07');
    expect(report.weekly).toEqual([
      {
        weekStart: '2026-09-07',
        evaluations: 3,
        index: 37.5,
        averages: { comida: 2.67, cardapio: 0.5 },
      },
    ]);
  });

  it('importância: correlação da dimensão com a experiência geral', () => {
    expect(correlation([1, 2, 3], [1, 2, 3])).toBeNull(); // amostra pequena
    const xs = [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2];
    expect(correlation(xs, xs)).toBe(1);
    expect(
      correlation(
        xs,
        xs.map((x) => 6 - x)
      )
    ).toBe(-1);
    expect(
      correlation(
        xs,
        xs.map(() => 3)
      )
    ).toBeNull(); // sem variação

    const geralReal = question({ id: 'geral', code: 'experiencia_geral' });
    const values = ['otimo', 'bom', 'regular', 'ruim', 'pessimo'] as const;
    const sample = Array.from({ length: 12 }, (_, i) =>
      row({
        id: `s${i}`,
        evaluation_answers: [
          answer('comida', values[i % 5]), // comida acompanha a geral
          answer('cardapio', 'sim'), // cardápio não varia
          answer('geral', values[i % 5]),
        ],
      })
    );
    const r = buildReport(sample, [comida, cardapio, geralReal], {
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(r.questions.find((q) => q.id === 'comida')!.importance).toBe(1);
    expect(r.questions.find((q) => q.id === 'cardapio')!.importance).toBeNull();
    expect(r.questions.find((q) => q.id === 'geral')!.importance).toBeNull();
  });

  it('refeições críticas: pior índice, motivo mais citado e prato servido', () => {
    const menu = [{ date: '2026-09-10', meal: 'almoco' as const, main_dish: 'Feijoada' }];
    const sample = [
      row({ id: 'a', evaluation_answers: [answer('comida', 'ruim', ['fria'])] }),
      row({ id: 'b', evaluation_answers: [answer('comida', 'pessimo', ['fria', 'sabor'])] }),
      row({ id: 'c', evaluation_answers: [answer('comida', 'bom')] }),
      // jantar com 2 avaliações: não entra (mínimo 3)
      row({ id: 'd', meal: 'jantar', evaluation_answers: [answer('comida', 'pessimo', ['fria'])] }),
      row({ id: 'e', meal: 'jantar', evaluation_answers: [answer('comida', 'pessimo', ['fria'])] }),
    ];
    const r = buildReport(sample, [comida], { from: '2026-09-01', to: '2026-09-30' }, menu);
    expect(r.criticalMeals).toEqual([
      {
        date: '2026-09-10',
        meal: 'almoco',
        evaluations: 3,
        index: 33.3, // (25 + 0 + 75) / 3
        topReason: { label: 'Comida fria', count: 2 },
        mainDish: 'Feijoada',
      },
    ]);
  });

  it('pergunta desativada só aparece se tiver resposta no período', () => {
    const inativa = question({ id: 'antiga', active: false });
    const r = buildReport(rows, [comida, inativa], { from: '2026-09-01', to: '2026-09-30' });
    expect(r.questions.map((q) => q.id)).toEqual(['comida']);
  });

  // ---------- Recortes do dashboard (RF09/RF11) ----------

  // sem "experiencia_geral" respondida nas linhas, o foco cai na primeira
  // pergunta de escala ativa (comida)
  it('recorte por refeição com a pergunta foco', () => {
    const geralAtiva = question({ id: 'geral', code: 'experiencia_geral' });
    const r = buildReport(
      [
        row({ id: 'a', meal: 'cafe', evaluation_answers: [answer('geral', 'bom')] }),
        row({ id: 'b', meal: 'almoco', evaluation_answers: [answer('geral', 'pessimo')] }),
        row({ id: 'c', meal: 'almoco', evaluation_answers: [answer('comida', 'otimo')] }),
      ],
      [comida, geralAtiva],
      { from: '2026-09-01', to: '2026-09-30' }
    );
    expect(r.focusQuestionId).toBe('geral');
    expect(r.byMeal).toEqual([
      { meal: 'cafe', evaluations: 1, answered: 1, average: 4, negatives: 0, index: 75 },
      { meal: 'almoco', evaluations: 2, answered: 1, average: 1, negatives: 1, index: 50 },
    ]);
  });

  it('o filtro de indicador vira a pergunta foco dos recortes', () => {
    const r = buildReport(rows, [comida, cardapio, geral], {
      from: '2026-09-01',
      to: '2026-09-30',
      questionId: 'cardapio',
    });
    expect(r.focusQuestionId).toBe('cardapio');
    expect(r.byMeal).toEqual([
      { meal: 'almoco', evaluations: 3, answered: 2, average: 0.5, negatives: 1, index: 37.5 },
    ]);
  });

  it('recorte por dia da semana, com o detalhe por refeição', () => {
    // 10/09/2026 é quinta (4); 13/09/2026 é domingo (0)
    const r = buildReport(
      [
        row({ id: 'a', meal_date: '2026-09-10', evaluation_answers: [answer('comida', 'bom')] }),
        row({
          id: 'b',
          meal_date: '2026-09-10',
          meal: 'jantar',
          evaluation_answers: [answer('comida', 'ruim')],
        }),
        row({ id: 'c', meal_date: '2026-09-13', evaluation_answers: [answer('comida', 'otimo')] }),
      ],
      [comida],
      { from: '2026-09-01', to: '2026-09-30' }
    );
    expect(r.byWeekday).toEqual([
      {
        weekday: 0,
        evaluations: 1,
        answered: 1,
        average: 5,
        negatives: 0,
        index: 100,
        meals: { almoco: { evaluations: 1, answered: 1, average: 5, negatives: 0, index: 100 } },
      },
      {
        weekday: 4,
        evaluations: 2,
        answered: 2,
        average: 3,
        negatives: 1,
        index: 50,
        meals: {
          almoco: { evaluations: 1, answered: 1, average: 4, negatives: 0, index: 75 },
          jantar: { evaluations: 1, answered: 1, average: 2, negatives: 1, index: 25 },
        },
      },
    ]);
  });

  it('cruza as avaliações com o prato servido na mesma data e refeição', () => {
    const menu = [
      { date: '2026-09-10', meal: 'almoco' as const, main_dish: 'Frango assado' },
      { date: '2026-09-11', meal: 'almoco' as const, main_dish: '  frango assado ' },
      { date: '2026-09-12', meal: 'almoco' as const, main_dish: 'Feijoada' },
      { date: '2026-09-10', meal: 'jantar' as const, main_dish: 'Lasanha' },
    ];
    const r = buildReport(
      rows,
      [comida, cardapio, geral],
      { from: '2026-09-01', to: '2026-09-30' },
      menu
    );

    // pratos iguais com caixa/espaço diferentes são o mesmo prato; a
    // feijoada foi servida mas ninguém avaliou, então não entra
    expect(r.dishes.questionId).toBe('comida');
    expect(r.dishes.items).toEqual([
      {
        mainDish: 'Frango assado',
        servings: 2,
        evaluations: 3,
        answered: 3,
        average: 2.67,
        negatives: 2,
        index: 37.5,
      },
    ]);
  });

  it('o filtro de refeição deixa de fora os pratos das outras refeições', () => {
    const menu = [
      { date: '2026-09-10', meal: 'jantar' as const, main_dish: 'Lasanha' },
      { date: '2026-09-10', meal: 'almoco' as const, main_dish: 'Frango' },
    ];
    const r = buildReport(
      rows,
      [comida],
      { from: '2026-09-01', to: '2026-09-30', meal: 'jantar' },
      menu
    );
    expect(r.dishes.items).toEqual([]);
  });

  it('andamento das denúncias, tempo médio de resolução e SLA de 7 dias', () => {
    const r = buildReport(
      [
        row({ id: 'a', comment: 'x', comment_kind: 'denuncia' }),
        row({
          id: 'b',
          comment: 'y',
          comment_kind: 'denuncia',
          treatment_status: 'em_apuracao',
          evaluation_attachments: [{ id: 'f', storage_path: 'p', content_type: 'image/jpeg' }],
        }),
        row({
          id: 'c',
          comment: 'z',
          comment_kind: 'denuncia',
          treatment_status: 'resolvida',
          created_at: '2026-09-10T12:00:00Z',
          treatment_updated_at: '2026-09-13T00:00:00Z',
        }),
        row({ id: 'd', comment: 'elogio', comment_kind: 'comentario' }),
      ],
      [comida],
      { from: '2026-09-01', to: '2026-09-30' },
      [],
      // "hoje" fixo: as duas abertas (criadas em 10/09) têm 9 dias
      { now: new Date('2026-09-20T00:00:00Z') }
    );
    expect(r.treatment).toEqual({
      recebida: 1,
      em_apuracao: 1,
      resolvida: 1,
      averageResolutionDays: 2.5,
      resolvedWithin7Days: 1,
      openOver7Days: 2,
      oldestOpenDays: 9,
      withAttachments: 1,
    });
    expect(r.reports).toBe(3);
    expect(r.reportsOpen).toBe(2);
  });

  it('tempo de resolução usa report_resolved_at, não a última anotação (sql/019)', () => {
    const r = buildReport(
      [
        row({
          id: 'c',
          comment: 'z',
          comment_kind: 'denuncia',
          treatment_status: 'resolvida',
          created_at: '2026-09-10T12:00:00Z',
          report_resolved_at: '2026-09-11T12:00:00Z',
          // anotação acrescentada 10 dias depois de resolver
          treatment_updated_at: '2026-09-21T12:00:00Z',
        }),
      ],
      [comida],
      { from: '2026-09-01', to: '2026-09-30' }
    );
    expect(r.treatment.averageResolutionDays).toBe(1);
    expect(r.treatment.resolvedWithin7Days).toBe(1);
  });

  it('participação: fotos, resposta no mesmo dia e perguntas por avaliação', () => {
    const r = buildReport(
      [
        row({
          id: 'a',
          meal_date: '2026-09-10',
          created_at: '2026-09-10T15:00:00Z', // 12h em Araranguá, mesmo dia
          evaluation_answers: [answer('comida', 'bom'), answer('geral', 'bom')],
          evaluation_attachments: [
            { id: 'f1', storage_path: 'p1', content_type: 'image/jpeg' },
            { id: 'f2', storage_path: 'p2', content_type: 'image/jpeg' },
          ],
        }),
        row({
          id: 'b',
          meal_date: '2026-09-10',
          created_at: '2026-09-11T02:30:00Z', // 23h30 do dia 10 em Araranguá
          evaluation_answers: [answer('geral', 'bom')],
        }),
        row({
          id: 'c',
          meal_date: '2026-09-10',
          created_at: '2026-09-11T12:00:00Z', // dia seguinte
          evaluation_answers: [answer('geral', 'bom')],
        }),
      ],
      [comida, geral],
      { from: '2026-09-01', to: '2026-09-30' }
    );
    expect(r.participation).toEqual({
      withAttachments: 1,
      attachments: 2,
      sameDay: 2,
      answersPerEvaluation: 1.33,
    });
  });

  it('sem avaliações, os recortes saem vazios e as médias nulas', () => {
    const r = buildReport([], [comida], { from: '2026-09-01', to: '2026-09-30' });
    expect(r.byMeal).toEqual([]);
    expect(r.byWeekday).toEqual([]);
    expect(r.dishes.items).toEqual([]);
    expect(r.index).toEqual({ score: null, target: 75, sampleSize: 0 });
    expect(r.weekly).toEqual([]);
    expect(r.criticalMeals).toEqual([]);
    expect(r.treatment.averageResolutionDays).toBeNull();
    expect(r.participation.answersPerEvaluation).toBeNull();
  });
});

describe('filterEvaluations', () => {
  it('filtra por pergunta respondida e por motivo marcado', () => {
    const base = { from: '2026-09-01', to: '2026-09-30' };
    expect(filterEvaluations(rows, { ...base, questionId: 'cardapio' }).map((r) => r.id)).toEqual([
      'e1',
      'e2',
    ]);
    expect(filterEvaluations(rows, { ...base, reasonId: 'sabor' }).map((r) => r.id)).toEqual([
      'e3',
    ]);
  });
});
