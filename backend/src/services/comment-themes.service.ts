import { supabase } from '../lib/supabase';
import { Meal } from '../types/menu';
import { CommentTheme, ThemeReport } from '../types/themes';
import { addDays } from '../utils/dates';
import { INVALID_ID, ServiceError } from '../utils/service-error';
import { excerpt, themesOf } from '../utils/themes';

// RF08/RF09 — temas dos comentários (sql/027) e o relatório do período.

const COLUMNS = 'id, label, keywords, position, active';
const UNIQUE_VIOLATION = '23505';
// teto de comentários lidos por período (como a lista do histórico)
const MAX_COMMENTS = 5000;
const PAGE_SIZE = 1000;
const EXAMPLES_PER_THEME = 2;

export async function listThemes(): Promise<CommentTheme[]> {
  const { data, error } = await supabase
    .from('comment_themes')
    .select(COLUMNS)
    .order('position', { ascending: true })
    .order('label', { ascending: true });

  if (error) {
    console.error('Erro ao listar temas:', error);
    throw new ServiceError(500, 'Não foi possível carregar os temas');
  }
  return (data ?? []) as CommentTheme[];
}

export interface ThemeInput {
  label?: string;
  keywords?: string[];
  active?: boolean;
  position?: number;
}

export async function createTheme(input: Required<Pick<ThemeInput, 'label' | 'keywords'>>) {
  const themes = await listThemes();
  const position = Math.max(0, ...themes.map((t) => t.position)) + 10;
  const { data, error } = await supabase
    .from('comment_themes')
    .insert({ label: input.label, keywords: input.keywords, position })
    .select(COLUMNS)
    .single();

  if (error || !data) {
    if (error?.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Já existe um tema com esse nome');
    }
    console.error('Erro ao criar tema:', error);
    throw new ServiceError(500, 'Não foi possível criar o tema');
  }
  return data as CommentTheme;
}

export async function updateTheme(id: string, input: ThemeInput): Promise<CommentTheme> {
  const { data, error } = await supabase
    .from('comment_themes')
    .update(input)
    .eq('id', id)
    .select(COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Tema não encontrado');
    if (error.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Já existe um tema com esse nome');
    }
    console.error('Erro ao atualizar tema:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o tema');
  }
  if (!data) throw new ServiceError(404, 'Tema não encontrado');
  return data as CommentTheme;
}

interface CommentRow {
  comment: string;
  comment_kind: string | null;
  evaluation_answers: { answer_options: { negative: boolean } | { negative: boolean }[] | null }[];
}

async function fetchComments(
  from: string,
  to: string,
  meal: Meal | undefined
): Promise<{ rows: CommentRow[]; truncated: boolean }> {
  const rows: CommentRow[] = [];
  for (let start = 0; start <= MAX_COMMENTS; start += PAGE_SIZE) {
    const end = Math.min(start + PAGE_SIZE, MAX_COMMENTS + 1) - 1;
    let query = supabase
      .from('evaluations')
      .select('comment, comment_kind, evaluation_answers(answer_options(negative))')
      .gte('meal_date', from)
      .lte('meal_date', to)
      .not('comment', 'is', null)
      .neq('comment', '');
    if (meal) query = query.eq('meal', meal);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(start, end);

    if (error) {
      console.error('Erro ao consultar comentários:', error);
      throw new ServiceError(500, 'Não foi possível analisar os comentários');
    }
    const page = (data ?? []) as CommentRow[];
    rows.push(...page);
    if (page.length < end - start + 1) break;
  }
  const truncated = rows.length > MAX_COMMENTS;
  return { rows: truncated ? rows.slice(0, MAX_COMMENTS) : rows, truncated };
}

function hasProblem(row: CommentRow): boolean {
  if (row.comment_kind === 'denuncia') return true;
  return row.evaluation_answers.some((a) => {
    const option = Array.isArray(a.answer_options) ? a.answer_options[0] : a.answer_options;
    return option?.negative === true;
  });
}

/**
 * RF08/RF09 — temas que mais apareceram nos comentários do período, com o
 * período anterior de mesmo tamanho para comparar. withExamples: trechos de
 * exemplo só para quem pode ler comentários (aba Histórico) — a aba
 * Dashboard sozinha vê só as contagens.
 */
export async function themeReport(
  filters: { from: string; to: string; meal?: Meal },
  withExamples: boolean
): Promise<ThemeReport> {
  const days =
    (Date.parse(`${filters.to}T00:00:00Z`) - Date.parse(`${filters.from}T00:00:00Z`)) / 86_400_000 +
    1;
  const previous = { from: addDays(filters.from, -days), to: addDays(filters.from, -1) };

  const [themes, current, before] = await Promise.all([
    listThemes(),
    fetchComments(filters.from, filters.to, filters.meal),
    fetchComments(previous.from, previous.to, filters.meal),
  ]);
  const active = themes.filter((t) => t.active);

  const stats = new Map(
    active.map((t) => [t.id, { count: 0, previous: 0, withProblem: 0, examples: [] as string[] }])
  );
  let classified = 0;
  let withProblem = 0;

  for (const row of current.rows) {
    const ids = themesOf(row.comment, active);
    const problem = hasProblem(row);
    if (problem) withProblem += 1;
    if (ids.length > 0) classified += 1;
    for (const id of ids) {
      const s = stats.get(id)!;
      s.count += 1;
      if (problem) s.withProblem += 1;
      if (withExamples && s.examples.length < EXAMPLES_PER_THEME) {
        s.examples.push(excerpt(row.comment));
      }
    }
  }
  for (const row of before.rows) {
    for (const id of themesOf(row.comment, active)) stats.get(id)!.previous += 1;
  }

  return {
    from: filters.from,
    to: filters.to,
    previous,
    comments: current.rows.length,
    classified,
    withProblem,
    themes: active
      .map((t) => ({ id: t.id, label: t.label, ...stats.get(t.id)! }))
      .filter((t) => t.count > 0 || t.previous > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR')),
    truncated: current.truncated,
  };
}
