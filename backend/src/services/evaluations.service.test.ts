import { beforeEach, describe, expect, it, vi } from 'vitest';

// cleanupOldAttachments e a dupla url/downloadUrl do histórico (RF08, LGPD —
// prazo de 90 dias e permissão de baixar a foto, decisão da CIAE). Mocka só
// a borda com o Supabase (tabela evaluation_attachments + Storage).

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  remove: vi.fn(),
  deleteIn: vi.fn(),
  createSignedUrls: vi.fn(),
  // intervalos pedidos com .range(from, to) — paginação do PostgREST
  ranges: [] as [number, number][],
}));

vi.mock('../lib/supabase', () => {
  function makeBuilder() {
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'lt', 'limit', 'gte', 'lte', 'eq', 'or', 'order']) {
      builder[method] = () => builder;
    }
    builder.range = (from: number, to: number) => {
      mocks.ranges.push([from, to]);
      return builder;
    };
    builder.delete = () => ({ in: mocks.deleteIn });
    builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(mocks.list()).then(resolve, reject);
    return builder;
  }

  return {
    supabase: {
      from: () => makeBuilder(),
      storage: {
        from: () => ({
          remove: mocks.remove,
          createSignedUrls: mocks.createSignedUrls,
        }),
      },
    },
  };
});

import { cleanupOldAttachments, listEvaluations } from './evaluations.service';

beforeEach(() => {
  mocks.list.mockReset();
  mocks.ranges = [];
  mocks.remove.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.deleteIn.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.createSignedUrls.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('cleanupOldAttachments', () => {
  it('sem anexo vencido, não chama Storage nem o delete', async () => {
    mocks.list.mockReturnValue({ data: [], error: null });

    await expect(cleanupOldAttachments()).resolves.toEqual({ removed: 0 });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.deleteIn).not.toHaveBeenCalled();
  });

  it('remove do Storage e depois do banco, nessa ordem', async () => {
    mocks.list.mockReturnValue({
      data: [
        { id: 'a1', storage_path: '2026-01/x.jpg' },
        { id: 'a2', storage_path: '2026-01/y.jpg' },
      ],
      error: null,
    });

    const order: string[] = [];
    mocks.remove.mockImplementation(async () => {
      order.push('storage');
      return { data: [], error: null };
    });
    mocks.deleteIn.mockImplementation(async () => {
      order.push('banco');
      return { data: [], error: null };
    });

    await expect(cleanupOldAttachments()).resolves.toEqual({ removed: 2 });
    expect(mocks.remove).toHaveBeenCalledWith(['2026-01/x.jpg', '2026-01/y.jpg']);
    expect(mocks.deleteIn).toHaveBeenCalledWith('id', ['a1', 'a2']);
    expect(order).toEqual(['storage', 'banco']);
  });

  it('erro ao remover do Storage: não tenta apagar do banco e lança ServiceError', async () => {
    mocks.list.mockReturnValue({ data: [{ id: 'a1', storage_path: 'x.jpg' }], error: null });
    mocks.remove.mockResolvedValue({ data: null, error: { message: 'boom' } });

    await expect(cleanupOldAttachments()).rejects.toMatchObject({ statusCode: 500 });
    expect(mocks.deleteIn).not.toHaveBeenCalled();
  });

  it('erro ao consultar os anexos vencidos lança ServiceError', async () => {
    mocks.list.mockReturnValue({ data: null, error: { message: 'boom' } });

    await expect(cleanupOldAttachments()).rejects.toMatchObject({ statusCode: 500 });
  });
});

describe('listEvaluations — urls das imagens', () => {
  it('cada anexo recebe url (exibição) e downloadUrl (Content-Disposition: attachment)', async () => {
    mocks.list.mockReturnValue({
      data: [
        {
          id: 'ev-1',
          meal_date: '2026-10-01',
          meal: 'almoco',
          comment: null,
          comment_kind: null,
          created_at: '2026-10-01T12:00:00Z',
          evaluation_attachments: [
            { id: 'att-1', storage_path: 'p/x.jpg', content_type: 'image/jpeg' },
          ],
          evaluation_answers: [],
        },
      ],
      error: null,
    });

    mocks.createSignedUrls
      .mockResolvedValueOnce({
        data: [{ path: 'p/x.jpg', signedUrl: 'https://view/x' }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ path: 'p/x.jpg', signedUrl: 'https://download/x' }],
        error: null,
      });

    const {
      items: [row],
    } = await listEvaluations({ from: '2026-10-01', to: '2026-10-01' });

    expect(row.attachments).toEqual([
      { id: 'att-1', url: 'https://view/x', downloadUrl: 'https://download/x' },
    ]);
    expect(mocks.createSignedUrls).toHaveBeenCalledTimes(2);
    expect(mocks.createSignedUrls.mock.calls[1][2]).toEqual({ download: true });
  });
});

describe('listEvaluations — paginação (PostgREST devolve no máximo 1000 linhas)', () => {
  function rows(count: number, offset = 0) {
    return Array.from({ length: count }, (_, i) => ({
      id: `ev-${offset + i}`,
      meal_date: '2026-10-01',
      meal: 'almoco',
      comment: null,
      comment_kind: null,
      created_at: '2026-10-01T12:00:00Z',
      evaluation_attachments: [],
      evaluation_answers: [],
    }));
  }

  it('busca a página seguinte enquanto a anterior vier cheia e junta tudo', async () => {
    // antes: um único .limit(5000), que o Supabase corta em 1000 — o
    // dashboard de um período com 1601 avaliações contava só 1000
    mocks.list
      .mockReturnValueOnce({ data: rows(1000), error: null })
      .mockReturnValueOnce({ data: rows(601, 1000), error: null });

    const { items, truncated } = await listEvaluations({ from: '2026-08-01', to: '2026-10-31' });

    expect(items).toHaveLength(1601);
    expect(new Set(items.map((r) => r.id)).size).toBe(1601);
    expect(truncated).toBe(false);
    expect(mocks.ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it('para na primeira página quando ela não vem cheia', async () => {
    mocks.list.mockReturnValueOnce({ data: rows(3), error: null });

    const { items } = await listEvaluations({ from: '2026-10-01', to: '2026-10-31' });
    expect(items).toHaveLength(3);
    expect(mocks.ranges).toEqual([[0, 999]]);
  });

  it('acima do teto de 5000, devolve as 5000 e avisa (truncated), sem cortar calado', async () => {
    for (let page = 0; page < 5; page += 1) {
      mocks.list.mockReturnValueOnce({ data: rows(1000, page * 1000), error: null });
    }
    // a linha a mais que o teto, pedida só para saber se sobrou algo
    mocks.list.mockReturnValueOnce({ data: rows(1, 5000), error: null });

    const { items, truncated } = await listEvaluations({ from: '2026-01-01', to: '2026-10-31' });
    expect(items).toHaveLength(5000);
    expect(truncated).toBe(true);
    expect(mocks.ranges.at(-1)).toEqual([5000, 5000]);
  });

  it('exatamente 5000 não é corte', async () => {
    for (let page = 0; page < 5; page += 1) {
      mocks.list.mockReturnValueOnce({ data: rows(1000, page * 1000), error: null });
    }
    mocks.list.mockReturnValueOnce({ data: [], error: null });

    const { items, truncated } = await listEvaluations({ from: '2026-01-01', to: '2026-10-31' });
    expect(items).toHaveLength(5000);
    expect(truncated).toBe(false);
  });

  it('erro numa página seguinte vira ServiceError (não devolve o período pela metade)', async () => {
    mocks.list
      .mockReturnValueOnce({ data: rows(1000), error: null })
      .mockReturnValueOnce({ data: null, error: { message: 'boom' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(listEvaluations({ from: '2026-08-01', to: '2026-10-31' })).rejects.toMatchObject({
      statusCode: 500,
    });
  });
});
