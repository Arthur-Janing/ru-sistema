import { supabase } from '../lib/supabase';
import { MEALS, Meal } from '../types/menu';
import { CreateReviewInput, Review, ReviewSummary } from '../types/review';
import { buildCsv } from '../utils/csv';
import { ServiceError } from '../utils/service-error';

// RF05/RF06/RF07/RF08/RF14 — registra uma avaliação (café da manhã, almoço ou jantar).
// userId já vem resolvido pelo controller (null se anônimo ou não autenticado).
export async function createReview(
  input: CreateReviewInput,
  userId: string | null
): Promise<Review> {
  const isAnonymous = input.anonymous === true;

  const { data, error } = await supabase
    .from('reviews')
    .insert({
      date: input.date,
      meal: input.meal,
      rating: input.rating,
      comment:
        typeof input.comment === 'string' && input.comment.trim() !== '' ? input.comment : null,
      anonymous: isAnonymous,
      user_id: isAnonymous ? null : userId,
    })
    .select()
    .single();

  if (error || !data) {
    console.error('Erro ao registrar avaliação:', error);
    throw new ServiceError(500, 'Não foi possível registrar a avaliação');
  }

  return data;
}

// Identifica o usuário a partir do header Authorization, se presente e válido.
// Autenticação é opcional em POST /reviews (rota pública) — um token ausente
// ou inválido não derruba a requisição, só resulta em avaliação sem usuário.
export async function resolveUserIdFromToken(
  authHeader: string | undefined
): Promise<string | null> {
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const { data } = await supabase.auth.getUser(token);

  return data?.user?.id ?? null;
}

// RF09/RF10 — lista todas as avaliações para o dashboard gerencial.
export async function listReviews(): Promise<Review[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .order('date', { ascending: false })
    .order('meal', { ascending: true });

  if (error) {
    console.error('Erro ao listar avaliações:', error);
    throw new ServiceError(500, 'Não foi possível listar as avaliações');
  }

  return data ?? [];
}

// RF09/RF11 — médias de nota por data/refeição, para os gráficos estatísticos.
export async function getReviewsSummary(): Promise<ReviewSummary[]> {
  const { data, error } = await supabase.from('reviews').select('date, meal, rating');

  if (error) {
    console.error('Erro ao calcular resumo de avaliações:', error);
    throw new ServiceError(500, 'Não foi possível calcular o resumo das avaliações');
  }

  const buckets = new Map<string, { date: string; meal: Meal; total: number; count: number }>();

  for (const row of data ?? []) {
    const key = `${row.date}|${row.meal}`;
    const bucket = buckets.get(key) ?? {
      date: row.date,
      meal: row.meal as Meal,
      total: 0,
      count: 0,
    };
    bucket.total += row.rating;
    bucket.count += 1;
    buckets.set(key, bucket);
  }

  return Array.from(buckets.values())
    .map(({ date, meal, total, count }) => ({
      date,
      meal,
      averageRating: Math.round((total / count) * 100) / 100,
      count,
    }))
    .sort((a, b) =>
      a.date === b.date
        ? MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal)
        : a.date.localeCompare(b.date)
    );
}

// RF13 — exporta todas as avaliações em CSV para download.
export async function exportReviewsCsv(): Promise<{ csv: string; filename: string }> {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .order('date', { ascending: false })
    .order('meal', { ascending: true });

  if (error) {
    console.error('Erro ao exportar avaliações:', error);
    throw new ServiceError(500, 'Não foi possível exportar as avaliações');
  }

  const columns = ['id', 'date', 'meal', 'rating', 'comment', 'anonymous', 'user_id', 'created_at'];
  const csv = buildCsv(columns, data ?? []);
  const filename = `avaliacoes-${new Date().toISOString().slice(0, 10)}.csv`;

  return { csv, filename };
}
