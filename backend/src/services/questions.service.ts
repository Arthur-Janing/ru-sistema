import { supabase } from '../lib/supabase';
import { Question, QuestionKind, QuestionReason, YesNoValue } from '../types/evaluation';
import { ServiceError } from '../utils/service-error';

// Perguntas (indicadores), motivos e configurações da avaliação — editáveis
// pelo painel admin sem mudar código (sustentabilidade da ferramenta).

const QUESTION_COLUMNS =
  'id, code, dimension, prompt, kind, negative_answer, required, position, active, question_reasons(id, question_id, label, position, active)';

type QuestionRow = Omit<Question, 'reasons'> & { question_reasons: QuestionReason[] | null };

function toQuestion(row: QuestionRow, onlyActiveReasons: boolean): Question {
  const { question_reasons, ...question } = row;
  const reasons = (question_reasons ?? [])
    .filter((r) => !onlyActiveReasons || r.active)
    .sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
  return { ...question, reasons };
}

/**
 * Lista as perguntas em ordem de exibição. onlyActive=true (formulário
 * público) traz só perguntas e motivos ativos; false (admin, relatórios)
 * traz tudo, inclusive o que foi desativado, para não perder o histórico.
 */
export async function listQuestions(onlyActive: boolean): Promise<Question[]> {
  let query = supabase.from('questions').select(QUESTION_COLUMNS);
  if (onlyActive) query = query.eq('active', true);

  const { data, error } = await query.order('position', { ascending: true });

  if (error) {
    console.error('Erro ao listar perguntas:', error);
    throw new ServiceError(500, 'Não foi possível carregar as perguntas');
  }

  return ((data ?? []) as QuestionRow[]).map((row) => toQuestion(row, onlyActive));
}

export interface CreateQuestionInput {
  code: string;
  dimension: string;
  prompt: string;
  kind: QuestionKind;
  negativeAnswer: YesNoValue | null;
  required: boolean;
  position: number;
  reasons: string[];
}

export async function createQuestion(input: CreateQuestionInput): Promise<Question> {
  const { data, error } = await supabase
    .from('questions')
    .insert({
      code: input.code,
      dimension: input.dimension,
      prompt: input.prompt,
      kind: input.kind,
      negative_answer: input.kind === 'sim_nao' ? input.negativeAnswer : null,
      required: input.required,
      position: input.position,
    })
    .select('id')
    .single();

  if (error || !data) {
    if (error?.code === '23505') {
      throw new ServiceError(409, 'Já existe uma pergunta com esse código');
    }
    console.error('Erro ao criar pergunta:', error);
    throw new ServiceError(500, 'Não foi possível criar a pergunta');
  }

  if (input.reasons.length > 0) {
    const { error: reasonsError } = await supabase.from('question_reasons').insert(
      input.reasons.map((label, index) => ({
        question_id: data.id,
        label,
        position: (index + 1) * 10,
      }))
    );

    if (reasonsError) {
      console.error('Erro ao criar motivos da pergunta:', reasonsError);
      throw new ServiceError(500, 'Pergunta criada, mas não foi possível salvar os motivos');
    }
  }

  return getQuestion(data.id);
}

async function getQuestion(id: string): Promise<Question> {
  const { data, error } = await supabase
    .from('questions')
    .select(QUESTION_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('Erro ao carregar pergunta:', error);
    throw new ServiceError(500, 'Não foi possível carregar a pergunta');
  }
  if (!data) {
    throw new ServiceError(404, 'Pergunta não encontrada');
  }

  return toQuestion(data as QuestionRow, false);
}

// Código e tipo não mudam depois de criados: são o que liga as respostas
// antigas à pergunta. Para mudar o sentido, crie outra e desative esta.
export interface UpdateQuestionInput {
  dimension?: string;
  prompt?: string;
  negativeAnswer?: YesNoValue;
  required?: boolean;
  position?: number;
  active?: boolean;
}

export async function updateQuestion(id: string, input: UpdateQuestionInput): Promise<Question> {
  const current = await getQuestion(id);

  const changes: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.dimension !== undefined) changes.dimension = input.dimension;
  if (input.prompt !== undefined) changes.prompt = input.prompt;
  if (input.required !== undefined) changes.required = input.required;
  if (input.position !== undefined) changes.position = input.position;
  if (input.active !== undefined) changes.active = input.active;
  if (input.negativeAnswer !== undefined) {
    if (current.kind !== 'sim_nao') {
      throw new ServiceError(400, 'negativeAnswer só vale para perguntas Sim/Não');
    }
    changes.negative_answer = input.negativeAnswer;
  }

  const { error } = await supabase.from('questions').update(changes).eq('id', id);

  if (error) {
    console.error('Erro ao atualizar pergunta:', error);
    throw new ServiceError(500, 'Não foi possível atualizar a pergunta');
  }

  return getQuestion(id);
}

export async function createReason(
  questionId: string,
  label: string,
  position: number | undefined
): Promise<Question> {
  const question = await getQuestion(questionId);
  const nextPosition = position ?? Math.max(0, ...question.reasons.map((r) => r.position)) + 10;

  const { error } = await supabase
    .from('question_reasons')
    .insert({ question_id: questionId, label, position: nextPosition });

  if (error) {
    if (error.code === '23505') {
      throw new ServiceError(409, 'Essa pergunta já tem um motivo com esse texto');
    }
    console.error('Erro ao criar motivo:', error);
    throw new ServiceError(500, 'Não foi possível criar o motivo');
  }

  return getQuestion(questionId);
}

export async function updateReason(
  reasonId: string,
  input: { label?: string; position?: number; active?: boolean }
): Promise<Question> {
  const { data, error } = await supabase
    .from('question_reasons')
    .update(input)
    .eq('id', reasonId)
    .select('question_id')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      throw new ServiceError(409, 'Essa pergunta já tem um motivo com esse texto');
    }
    console.error('Erro ao atualizar motivo:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o motivo');
  }
  if (!data) {
    throw new ServiceError(404, 'Motivo não encontrado');
  }

  return getQuestion(data.question_id);
}

// ---------- Configurações ----------

export interface EvaluationSettings {
  retroDays: number;
  // meta do índice de satisfação (0–100) mostrada no dashboard (RF09)
  satisfactionTarget: number;
}

const DEFAULT_RETRO_DAYS = 3;
export const MAX_RETRO_DAYS = 30;
export const DEFAULT_SATISFACTION_TARGET = 75;

// Chaves em app_settings (sql/007 cria a primeira; a segunda nasce no
// primeiro PUT /questions/settings com satisfactionTarget).
const SETTING_KEYS = {
  retroDays: 'janela_retroativa_dias',
  satisfactionTarget: 'meta_satisfacao',
} as const;

export async function getSettings(): Promise<EvaluationSettings> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', Object.values(SETTING_KEYS));

  if (error) {
    console.error('Erro ao carregar configurações:', error);
    throw new ServiceError(500, 'Não foi possível carregar as configurações');
  }

  const byKey = new Map(
    ((data ?? []) as { key?: string; value?: unknown }[]).map((row) => [row.key, row.value])
  );
  const retroDays = Number(byKey.get(SETTING_KEYS.retroDays));
  const target = Number(byKey.get(SETTING_KEYS.satisfactionTarget));
  return {
    retroDays: Number.isInteger(retroDays) && retroDays >= 0 ? retroDays : DEFAULT_RETRO_DAYS,
    satisfactionTarget:
      Number.isFinite(target) && target >= 0 && target <= 100
        ? target
        : DEFAULT_SATISFACTION_TARGET,
  };
}

export async function updateSettings(settings: EvaluationSettings): Promise<EvaluationSettings> {
  const updated_at = new Date().toISOString();
  const { error } = await supabase.from('app_settings').upsert([
    { key: SETTING_KEYS.retroDays, value: settings.retroDays, updated_at },
    { key: SETTING_KEYS.satisfactionTarget, value: settings.satisfactionTarget, updated_at },
  ]);

  if (error) {
    console.error('Erro ao salvar configurações:', error);
    throw new ServiceError(500, 'Não foi possível salvar as configurações');
  }

  return settings;
}
