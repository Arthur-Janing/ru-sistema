import { beforeEach, describe, expect, it, vi } from 'vitest';

// cleanupOldAttachments e a dupla url/downloadUrl do histórico (RF08, LGPD —
// prazo de 90 dias e permissão de baixar a foto, decisão da CIAE). Mocka só
// a borda com o Supabase (tabela evaluation_attachments + Storage).

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  remove: vi.fn(),
  deleteIn: vi.fn(),
  createSignedUrls: vi.fn(),
}));

vi.mock('../lib/supabase', () => {
  function makeBuilder() {
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'lt', 'limit', 'gte', 'lte', 'eq', 'order']) {
      builder[method] = () => builder;
    }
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

    const [row] = await listEvaluations({ from: '2026-10-01', to: '2026-10-01' });

    expect(row.attachments).toEqual([
      { id: 'att-1', url: 'https://view/x', downloadUrl: 'https://download/x' },
    ]);
    expect(mocks.createSignedUrls).toHaveBeenCalledTimes(2);
    expect(mocks.createSignedUrls.mock.calls[1][2]).toEqual({ download: true });
  });
});
