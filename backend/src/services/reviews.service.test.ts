import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getReviewsSummary } from './reviews.service';

// getReviewsSummary faz supabase.from('reviews').select('date, meal, rating')
// e agrupa em memória — é essa lógica de agrupamento/arredondamento que este
// teste cobre, mockando só a borda com o Supabase (RF09/RF11).
const selectMock = vi.fn();

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({ select: selectMock })),
  },
}));

describe('getReviewsSummary', () => {
  beforeEach(() => {
    selectMock.mockReset();
  });

  it('agrupa por data+refeição e calcula a média arredondada em 2 casas', async () => {
    selectMock.mockResolvedValue({
      data: [
        { date: '2026-09-08', meal: 'almoco', rating: 5 },
        { date: '2026-09-08', meal: 'almoco', rating: 4 },
        { date: '2026-09-08', meal: 'almoco', rating: 4 },
        { date: '2026-09-08', meal: 'jantar', rating: 3 },
        { date: '2026-09-08', meal: 'cafe', rating: 5 },
        { date: '2026-09-09', meal: 'almoco', rating: 2 },
      ],
      error: null,
    });

    const summary = await getReviewsSummary();

    // dentro do mesmo dia, ordem cronológica (café → almoço → jantar), não alfabética
    expect(summary).toEqual([
      { date: '2026-09-08', meal: 'cafe', averageRating: 5, count: 1 },
      { date: '2026-09-08', meal: 'almoco', averageRating: 4.33, count: 3 },
      { date: '2026-09-08', meal: 'jantar', averageRating: 3, count: 1 },
      { date: '2026-09-09', meal: 'almoco', averageRating: 2, count: 1 },
    ]);
  });

  it('devolve lista vazia quando não há avaliações', async () => {
    selectMock.mockResolvedValue({ data: [], error: null });

    expect(await getReviewsSummary()).toEqual([]);
  });

  it('lança ServiceError quando o Supabase devolve erro', async () => {
    selectMock.mockResolvedValue({ data: null, error: { message: 'falhou' } });

    await expect(getReviewsSummary()).rejects.toMatchObject({
      statusCode: 500,
    });
  });
});
