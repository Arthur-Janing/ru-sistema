import { describe, expect, it } from 'vitest';
import { EvaluationRow, Question } from '../types/evaluation';
import { buildReport, filterEvaluations, validateSubmission } from './evaluation-rules';

// Regras da avaliação por dimensões (RF05–RF09, RF11, RF14) — funções puras,
// testadas sem Supabase.

function question(overrides: Partial<Question> & Pick<Question, 'id'>): Question {
  return {
    code: overrides.id,
    dimension: overrides.id,
    prompt: `${overrides.id}?`,
    kind: 'escala',
    negative_answer: null,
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
  kind: 'sim_nao',
  negative_answer: 'nao',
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
    answers: [{ questionId: 'geral', value: 'bom' }],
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
      body({ answers: [{ questionId: 'comida', value: 'otimo' }] }),
      ctx
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Experiência geral/) });
  });

  it('Ruim/Péssimo exige pelo menos um motivo', () => {
    const semMotivo = body({
      answers: [
        { questionId: 'geral', value: 'bom' },
        { questionId: 'comida', value: 'pessimo' },
      ],
    });
    expect(validateSubmission(semMotivo, ctx)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/O que aconteceu|Informe o que aconteceu em "Comida"/),
    });

    const comMotivos = body({
      answers: [
        { questionId: 'geral', value: 'bom' },
        { questionId: 'comida', value: 'ruim', reasonIds: ['fria', 'sabor'], detail: '  gelada ' },
      ],
    });
    const result = validateSubmission(comMotivos, ctx);
    expect(result.ok && result.value.answers[1]).toEqual({
      question_id: 'comida',
      value: 'ruim',
      reason_ids: ['fria', 'sabor'],
      detail: 'gelada',
    });
  });

  it('Sim/Não: só a resposta negativa configurada abre os motivos', () => {
    const nao = body({
      answers: [
        { questionId: 'geral', value: 'bom' },
        { questionId: 'cardapio', value: 'nao' },
      ],
    });
    expect(validateSubmission(nao, ctx).ok).toBe(false);

    const sim = body({
      answers: [
        { questionId: 'geral', value: 'bom' },
        { questionId: 'cardapio', value: 'sim', reasonIds: ['faltou'], detail: 'ignorado' },
      ],
    });
    const result = validateSubmission(sim, ctx);
    // resposta positiva: motivos e detalhe são descartados
    expect(result.ok && result.value.answers[1]).toMatchObject({ reason_ids: [], detail: null });
  });

  it('recusa valor incompatível com o tipo, motivo de outra pergunta e pergunta desconhecida', () => {
    const cases = [
      [{ questionId: 'cardapio', value: 'otimo' }],
      [{ questionId: 'comida', value: 'sim' }],
      [{ questionId: 'comida', value: 'ruim', reasonIds: ['faltou'] }],
      [{ questionId: 'inexistente', value: 'bom' }],
    ];
    for (const extra of cases) {
      const result = validateSubmission(
        body({ answers: [{ questionId: 'geral', value: 'bom' }, ...extra] }),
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
            { questionId: 'geral', value: 'bom' },
            { questionId: 'geral', value: 'ruim' },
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

function answer(question_id: string, value: string, reasons: string[] = []) {
  return {
    question_id,
    value: value as EvaluationRow['evaluation_answers'][number]['value'],
    detail: null,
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

  it('série diária com a média de cada pergunta', () => {
    expect(report.daily).toEqual([
      { date: '2026-09-10', evaluations: 2, averages: { comida: 3.5, cardapio: 0.5 } },
      { date: '2026-09-11', evaluations: 1, averages: { comida: 1 } },
    ]);
  });

  it('pergunta desativada só aparece se tiver resposta no período', () => {
    const inativa = question({ id: 'antiga', active: false });
    const r = buildReport(rows, [comida, inativa], { from: '2026-09-01', to: '2026-09-30' });
    expect(r.questions.map((q) => q.id)).toEqual(['comida']);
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
