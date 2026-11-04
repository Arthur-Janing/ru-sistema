import { supabase } from '../lib/supabase';
import { AnswerType, Question, QuestionIndicator, QuestionReason } from '../types/evaluation';
import { INVALID_ID, ServiceError } from '../utils/service-error';
import { toAnswerType } from './answer-types.service';

// Perguntas (indicadores), motivos e configurações da avaliação — editáveis
// pelo painel admin sem mudar código (sustentabilidade da ferramenta).

// Código do Postgres para FK inexistente (tipo de resposta ou indicador que
// não existe) e para nome repetido
const FK_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';

// answer_types vem embutido pela FK answer_type_id, com as opções do tipo
const QUESTION_COLUMNS =
  'id, code, dimension, indicator_id, prompt, answer_type_id, required, position, active, answer_types(id, code, name, position, answer_options(id, answer_type_id, value, label, score, negative, position, active)), question_reasons(id, question_id, label, position, active)';

type AnswerTypeEmbed = Parameters<typeof toAnswerType>[0];
type QuestionRow = Omit<Question, 'reasons' | 'answer_type'> & {
  question_reasons: QuestionReason[] | null;
  // embed to-one: objeto; a lista é só defesa (cliente sem tipos gerados)
  answer_types: AnswerTypeEmbed | AnswerTypeEmbed[] | null;
};

// Tipo "vazio" para uma pergunta cujo tipo não veio (não deveria acontecer:
// a coluna é not null) — evita derrubar a listagem inteira.
const MISSING_TYPE: AnswerType = { id: '', code: '', name: '—', position: 0, options: [] };

function toQuestion(row: QuestionRow, onlyActive: boolean): Question {
  const { question_reasons, answer_types, ...question } = row;
  const reasons = (question_reasons ?? [])
    .filter((r) => !onlyActive || r.active)
    .sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
  const typeRow = Array.isArray(answer_types) ? answer_types[0] : answer_types;
  const answer_type = typeRow ? toAnswerType(typeRow, onlyActive) : MISSING_TYPE;
  return { ...question, answer_type, reasons };
}

/**
 * Lista as perguntas em ordem de exibição. onlyActive=true (formulário
 * público) traz só perguntas, motivos e opções de resposta ativos; false
 * (admin, relatórios) traz tudo, inclusive o que foi desativado, para não
 * perder o histórico.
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
  indicatorId: string;
  prompt: string;
  answerTypeId: string;
  required: boolean;
  position: number;
  reasons: string[];
}

export async function createQuestion(input: CreateQuestionInput): Promise<Question> {
  const { data, error } = await supabase
    .from('questions')
    .insert({
      code: input.code,
      // o banco copia o nome do indicador para dimension (gatilho da 028)
      indicator_id: input.indicatorId,
      prompt: input.prompt,
      answer_type_id: input.answerTypeId,
      required: input.required,
      position: input.position,
    })
    .select('id')
    .single();

  if (error || !data) {
    if (error?.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Já existe uma pergunta com esse código');
    }
    if (error?.code === FK_VIOLATION) {
      throw new ServiceError(400, 'Tipo de resposta ou indicador inexistente');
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
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Pergunta não encontrada');
    console.error('Erro ao carregar pergunta:', error);
    throw new ServiceError(500, 'Não foi possível carregar a pergunta');
  }
  if (!data) {
    throw new ServiceError(404, 'Pergunta não encontrada');
  }

  return toQuestion(data as QuestionRow, false);
}

// O código não muda depois de criado: é o que liga as respostas antigas à
// pergunta nos relatórios/CSV. O tipo de resposta pode ser trocado — cada
// resposta antiga continua apontando para a opção (e pontuação) que valia
// quando foi dada (evaluation_answers.option_id), então o histórico não
// se perde; só a média passa a misturar faixas se os tipos forem diferentes.
export interface UpdateQuestionInput {
  indicatorId?: string;
  prompt?: string;
  answerTypeId?: string;
  required?: boolean;
  position?: number;
  active?: boolean;
}

export async function updateQuestion(id: string, input: UpdateQuestionInput): Promise<Question> {
  const changes: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.indicatorId !== undefined) changes.indicator_id = input.indicatorId;
  if (input.prompt !== undefined) changes.prompt = input.prompt;
  if (input.answerTypeId !== undefined) changes.answer_type_id = input.answerTypeId;
  if (input.required !== undefined) changes.required = input.required;
  if (input.position !== undefined) changes.position = input.position;
  if (input.active !== undefined) changes.active = input.active;

  const { data, error } = await supabase
    .from('questions')
    .update(changes)
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === FK_VIOLATION) {
      throw new ServiceError(400, 'Tipo de resposta ou indicador inexistente');
    }
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Pergunta não encontrada');
    console.error('Erro ao atualizar pergunta:', error);
    throw new ServiceError(500, 'Não foi possível atualizar a pergunta');
  }
  if (!data) {
    throw new ServiceError(404, 'Pergunta não encontrada');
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
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Motivo não encontrado');
    console.error('Erro ao atualizar motivo:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o motivo');
  }
  if (!data) {
    throw new ServiceError(404, 'Motivo não encontrado');
  }

  return getQuestion(data.question_id);
}

// ---------- Indicadores (sql/028) ----------
// A lista de onde cada pergunta escolhe o indicador. Não se apaga: um
// indicador desativado some da lista de escolha, mas as perguntas que já o
// usam continuam com ele. Renomear renomeia as perguntas (gatilho no banco).

const INDICATOR_COLUMNS = 'id, name, position, active';

export async function listIndicators(): Promise<QuestionIndicator[]> {
  const { data, error } = await supabase
    .from('question_indicators')
    .select(INDICATOR_COLUMNS)
    .order('position', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    console.error('Erro ao listar indicadores:', error);
    throw new ServiceError(500, 'Não foi possível carregar os indicadores');
  }
  return (data ?? []) as QuestionIndicator[];
}

export async function createIndicator(name: string): Promise<QuestionIndicator> {
  const indicators = await listIndicators();
  const position = Math.max(0, ...indicators.map((i) => i.position)) + 10;
  const { data, error } = await supabase
    .from('question_indicators')
    .insert({ name, position })
    .select(INDICATOR_COLUMNS)
    .single();

  if (error || !data) {
    if (error?.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Já existe um indicador com esse nome');
    }
    console.error('Erro ao criar indicador:', error);
    throw new ServiceError(500, 'Não foi possível criar o indicador');
  }
  return data as QuestionIndicator;
}

export async function updateIndicator(
  id: string,
  input: { name?: string; position?: number; active?: boolean }
): Promise<QuestionIndicator> {
  const { data, error } = await supabase
    .from('question_indicators')
    .update(input)
    .eq('id', id)
    .select(INDICATOR_COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Indicador não encontrado');
    if (error.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Já existe um indicador com esse nome');
    }
    console.error('Erro ao atualizar indicador:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o indicador');
  }
  if (!data) throw new ServiceError(404, 'Indicador não encontrado');
  return data as QuestionIndicator;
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
