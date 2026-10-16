import { supabase } from '../lib/supabase';
import { AnswerOption, AnswerType } from '../types/evaluation';
import { INVALID_ID, ServiceError } from '../utils/service-error';
import { slugify } from '../utils/slug';

// Tipos de resposta (escalas) e suas opções — editáveis pelo painel admin
// (sql/018). Um tipo é o "formato" da resposta de uma pergunta: Ótimo…Péssimo,
// Sim/Não, Nota de 1 a 5... Cada opção tem pontuação (para as médias) e se
// indica problema (abre os motivos).

// Códigos do Postgres
const UNIQUE_VIOLATION = '23505';
const FK_VIOLATION = '23503';

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 10;

const TYPE_COLUMNS =
  'id, code, name, position, answer_options(id, answer_type_id, value, label, score, negative, position, active)';

type OptionRow = Omit<AnswerOption, 'score'> & { score: number | string };
type TypeRow = Omit<AnswerType, 'options'> & { answer_options: OptionRow[] | null };

// numeric chega como número pelo PostgREST, mas garante o tipo de qualquer jeito
export function toOption(row: OptionRow): AnswerOption {
  return { ...row, score: Number(row.score) };
}

export function toAnswerType(row: TypeRow, onlyActiveOptions: boolean): AnswerType {
  const { answer_options, ...type } = row;
  const options = (answer_options ?? [])
    .filter((o) => !onlyActiveOptions || o.active)
    .map(toOption)
    .sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
  return { ...type, options };
}

/** Todos os tipos com todas as opções (inclusive desativadas), na ordem. */
export async function listAnswerTypes(): Promise<AnswerType[]> {
  const { data, error } = await supabase
    .from('answer_types')
    .select(TYPE_COLUMNS)
    .order('position', { ascending: true });

  if (error) {
    console.error('Erro ao listar tipos de resposta:', error);
    throw new ServiceError(500, 'Não foi possível carregar os tipos de resposta');
  }

  return ((data ?? []) as TypeRow[]).map((row) => toAnswerType(row, false));
}

async function getAnswerType(id: string): Promise<AnswerType> {
  const { data, error } = await supabase
    .from('answer_types')
    .select(TYPE_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Tipo de resposta não encontrado');
    console.error('Erro ao carregar tipo de resposta:', error);
    throw new ServiceError(500, 'Não foi possível carregar o tipo de resposta');
  }
  if (!data) {
    throw new ServiceError(404, 'Tipo de resposta não encontrado');
  }

  return toAnswerType(data as TypeRow, false);
}

export interface OptionInput {
  label: string;
  score: number;
  negative: boolean;
}

export interface CreateAnswerTypeInput {
  name: string;
  options: OptionInput[];
}

export async function createAnswerType(input: CreateAnswerTypeInput): Promise<AnswerType> {
  const { data: existing, error: listError } = await supabase
    .from('answer_types')
    .select('code, position');
  if (listError) {
    console.error('Erro ao listar tipos de resposta:', listError);
    throw new ServiceError(500, 'Não foi possível criar o tipo de resposta');
  }
  const rows = (existing ?? []) as { code: string; position: number }[];
  const code = slugify(
    input.name,
    rows.map((r) => r.code),
    { fallback: 'tipo', min: 2 }
  );
  const position = Math.max(0, ...rows.map((r) => r.position)) + 10;

  const { data, error } = await supabase
    .from('answer_types')
    .insert({ code, name: input.name, position })
    .select('id')
    .single();

  if (error || !data) {
    console.error('Erro ao criar tipo de resposta:', error);
    throw new ServiceError(500, 'Não foi possível criar o tipo de resposta');
  }

  const values: string[] = [];
  const { error: optionsError } = await supabase.from('answer_options').insert(
    input.options.map((option, index) => {
      const value = slugify(option.label, values);
      values.push(value);
      return {
        answer_type_id: data.id,
        value,
        label: option.label,
        score: option.score,
        negative: option.negative,
        position: (index + 1) * 10,
      };
    })
  );

  if (optionsError) {
    console.error('Erro ao criar opções do tipo de resposta:', optionsError);
    // sem opções o tipo não serve para nada: desfaz
    await supabase.from('answer_types').delete().eq('id', data.id);
    throw new ServiceError(500, 'Não foi possível salvar as opções do tipo de resposta');
  }

  return getAnswerType(data.id);
}

export async function updateAnswerType(
  id: string,
  input: { name?: string; position?: number }
): Promise<AnswerType> {
  const { data, error } = await supabase
    .from('answer_types')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Tipo de resposta não encontrado');
    console.error('Erro ao atualizar tipo de resposta:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o tipo de resposta');
  }
  if (!data) {
    throw new ServiceError(404, 'Tipo de resposta não encontrado');
  }

  return getAnswerType(id);
}

// Só apaga um tipo que nenhuma pergunta usa (on delete restrict em
// questions.answer_type_id); as opções caem em cascata — e elas também só
// saem se nenhuma resposta aponta para elas.
export async function deleteAnswerType(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('answer_types')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === FK_VIOLATION) {
      throw new ServiceError(
        409,
        'Este tipo está em uso por alguma pergunta ou já tem respostas gravadas. Troque o tipo das perguntas antes de apagá-lo.'
      );
    }
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Tipo de resposta não encontrado');
    console.error('Erro ao apagar tipo de resposta:', error);
    throw new ServiceError(500, 'Não foi possível apagar o tipo de resposta');
  }
  if (!data) {
    throw new ServiceError(404, 'Tipo de resposta não encontrado');
  }
}

const DUPLICATE_LABEL = 'Esse tipo já tem uma opção com esse texto';
const TOO_FEW_ACTIVE = `Um tipo de resposta precisa de pelo menos ${MIN_OPTIONS} opções ativas`;

// "Bom" e "bom" seriam dois botões iguais no formulário — mesma regra da
// criação do tipo (answer-types.controller.ts). O banco só garante o código
// (value) único, e o código ganha sufixo (bom_2) em vez de colidir.
function sameLabel(a: string, b: string) {
  return a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR');
}

// Tipo (com todas as opções) de uma opção, para as regras que dependem das
// outras opções do mesmo tipo.
async function typeOfOption(optionId: string, action: string): Promise<AnswerType> {
  const { data: option, error } = await supabase
    .from('answer_options')
    .select('answer_type_id')
    .eq('id', optionId)
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Opção não encontrada');
    console.error('Erro ao carregar opção:', error);
    throw new ServiceError(500, `Não foi possível ${action} a opção`);
  }
  if (!option) {
    throw new ServiceError(404, 'Opção não encontrada');
  }

  return getAnswerType(option.answer_type_id);
}

export async function createOption(typeId: string, input: OptionInput): Promise<AnswerType> {
  const type = await getAnswerType(typeId);
  if (type.options.length >= MAX_OPTIONS) {
    throw new ServiceError(400, `Um tipo de resposta tem no máximo ${MAX_OPTIONS} opções`);
  }
  if (type.options.some((o) => sameLabel(o.label, input.label))) {
    throw new ServiceError(409, DUPLICATE_LABEL);
  }

  const { error } = await supabase.from('answer_options').insert({
    answer_type_id: typeId,
    value: slugify(
      input.label,
      type.options.map((o) => o.value)
    ),
    label: input.label,
    score: input.score,
    negative: input.negative,
    position: Math.max(0, ...type.options.map((o) => o.position)) + 10,
  });

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, DUPLICATE_LABEL);
    }
    console.error('Erro ao criar opção:', error);
    throw new ServiceError(500, 'Não foi possível criar a opção');
  }

  return getAnswerType(typeId);
}

export interface UpdateOptionInput {
  label?: string;
  score?: number;
  negative?: boolean;
  position?: number;
  active?: boolean;
}

export async function updateOption(
  optionId: string,
  input: UpdateOptionInput
): Promise<AnswerType> {
  // texto repetido e "desativar a penúltima opção ativa" dependem das outras
  // opções do tipo. Sem o segundo, um tipo podia ficar com uma opção só (ou
  // nenhuma) no formulário — e uma pergunta obrigatória desse tipo travava o
  // envio de qualquer avaliação.
  if (input.label !== undefined || input.active === false) {
    const type = await typeOfOption(optionId, 'atualizar');
    const others = type.options.filter((o) => o.id !== optionId);
    const label = input.label;
    if (label !== undefined && others.some((o) => sameLabel(o.label, label))) {
      throw new ServiceError(409, DUPLICATE_LABEL);
    }
    const current = type.options.find((o) => o.id === optionId);
    if (
      input.active === false &&
      current?.active &&
      others.filter((o) => o.active).length < MIN_OPTIONS
    ) {
      throw new ServiceError(400, TOO_FEW_ACTIVE);
    }
  }

  const { data, error } = await supabase
    .from('answer_options')
    .update(input)
    .eq('id', optionId)
    .select('answer_type_id')
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Opção não encontrada');
    console.error('Erro ao atualizar opção:', error);
    throw new ServiceError(500, 'Não foi possível atualizar a opção');
  }
  if (!data) {
    throw new ServiceError(404, 'Opção não encontrada');
  }

  return getAnswerType(data.answer_type_id);
}

// Opção com respostas gravadas não se apaga (on delete restrict), só se
// desativa — o histórico continua apontando para ela.
export async function deleteOption(optionId: string): Promise<AnswerType> {
  const type = await typeOfOption(optionId, 'apagar');
  if (type.options.length <= MIN_OPTIONS) {
    throw new ServiceError(400, `Um tipo de resposta precisa de pelo menos ${MIN_OPTIONS} opções`);
  }
  const option = type.options.find((o) => o.id === optionId);
  if (
    option?.active &&
    type.options.filter((o) => o.active && o.id !== optionId).length < MIN_OPTIONS
  ) {
    throw new ServiceError(400, TOO_FEW_ACTIVE);
  }

  const { error } = await supabase.from('answer_options').delete().eq('id', optionId);

  if (error) {
    if (error.code === FK_VIOLATION) {
      throw new ServiceError(
        409,
        'Essa opção já foi usada em respostas e não pode ser apagada — desative-a para tirá-la do formulário.'
      );
    }
    console.error('Erro ao apagar opção:', error);
    throw new ServiceError(500, 'Não foi possível apagar a opção');
  }

  return getAnswerType(type.id);
}
