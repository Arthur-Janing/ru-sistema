import { supabase } from '../lib/supabase';
import { Dish, DishCategory, DishInput } from '../types/dish';
import { CreateMenuEntryInput } from '../types/menu';
import { INVALID_ID, ServiceError } from '../utils/service-error';
import { normalizeText } from '../utils/themes';

// RF01/RF02 — catálogo de pratos (sql/029): a lista em que quem preenche o
// cardápio escolhe o prato em vez de digitar.

const COLUMNS = 'id, category, name, lactose, gluten, animal_origin, active, updated_at';
const UNIQUE_VIOLATION = '23505';
const DUPLICATE_MESSAGE = 'Esse prato já está na lista desta seção';

interface UsageRow {
  dish_category: string;
  dish_key: string;
  uses: number;
}

// Vezes que cada prato saiu no cardápio (RPC dish_usage, sql/030), por
// `${seção}|${chave do nome}`. Sem a contagem a lista continua saindo
// (em ordem alfabética): uma falha aqui não pode travar o cardápio.
async function usageByKey(): Promise<Map<string, number>> {
  try {
    const { data, error } = await supabase.rpc('dish_usage');
    if (error) {
      console.error('Erro ao contar o uso dos pratos:', error);
      return new Map();
    }
    const rows = Array.isArray(data) ? (data as UsageRow[]) : [];
    return new Map(rows.map((r) => [`${r.dish_category}|${r.dish_key}`, Number(r.uses) || 0]));
  } catch (err) {
    console.error('Erro ao contar o uso dos pratos:', err);
    return new Map();
  }
}

// O catálogo inteiro (ativos e desativados): é pequeno — dezenas de pratos
// por seção — e o painel filtra na tela. Cada prato vem com `uses` (vezes
// no cardápio), para a lista de escolha pôr os mais usados primeiro.
export async function listDishes(): Promise<Dish[]> {
  const [{ data, error }, usage] = await Promise.all([
    supabase
      .from('dishes')
      .select(`${COLUMNS}, name_key`)
      .order('category', { ascending: true })
      .order('name', { ascending: true }),
    usageByKey(),
  ]);

  if (error) {
    console.error('Erro ao listar pratos:', error);
    throw new ServiceError(500, 'Não foi possível carregar os pratos');
  }
  return ((data ?? []) as (Dish & { name_key: string })[]).map(({ name_key, ...dish }) => ({
    ...dish,
    uses: usage.get(`${dish.category}|${name_key}`) ?? 0,
  }));
}

function toRow(input: DishInput) {
  const row: Record<string, unknown> = {};
  if (input.category !== undefined) row.category = input.category;
  if (input.name !== undefined) row.name = input.name;
  if (input.lactose !== undefined) row.lactose = input.lactose;
  if (input.gluten !== undefined) row.gluten = input.gluten;
  if (input.animalOrigin !== undefined) row.animal_origin = input.animalOrigin;
  if (input.active !== undefined) row.active = input.active;
  return row;
}

// O prato da seção com este nome (mesma chave da coluna gerada name_key,
// sql/029: sem acento, minúsculas, um espaço).
async function findByName(category: DishCategory, name: string): Promise<Dish | null> {
  const { data, error } = await supabase
    .from('dishes')
    .select(COLUMNS)
    .eq('category', category)
    .eq('name_key', normalizeText(name))
    .maybeSingle();

  if (error) {
    console.error('Erro ao procurar prato:', error);
    return null;
  }
  return (data as Dish | null) ?? null;
}

/**
 * Cadastra o prato. Se ele já existe mas foi desativado, volta para a lista
 * com o nome e as marcações enviados agora (`reactivated`) — para quem usa,
 * desativar é "apagar", e cadastrar de novo tem que funcionar. Só recusa
 * (409) quando o prato está ativo, ou seja, já aparece na lista.
 */
export async function createDish(
  input: DishInput & { category: DishCategory; name: string }
): Promise<{ dish: Dish; reactivated: boolean }> {
  const { data, error } = await supabase
    .from('dishes')
    .insert(toRow(input))
    .select(COLUMNS)
    .single();

  if (!error && data) return { dish: data as Dish, reactivated: false };

  if (error?.code === UNIQUE_VIOLATION) {
    const existing = await findByName(input.category, input.name);
    if (existing?.active === false) {
      const dish = await updateDish(existing.id, { ...input, active: true });
      return { dish, reactivated: true };
    }
    throw new ServiceError(409, DUPLICATE_MESSAGE);
  }
  console.error('Erro ao cadastrar prato:', error);
  throw new ServiceError(500, 'Não foi possível cadastrar o prato');
}

export async function updateDish(id: string, input: DishInput): Promise<Dish> {
  const { data, error } = await supabase
    .from('dishes')
    .update({ ...toRow(input), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Prato não encontrado');
    if (error.code === UNIQUE_VIOLATION) throw new ServiceError(409, DUPLICATE_MESSAGE);
    console.error('Erro ao alterar prato:', error);
    throw new ServiceError(500, 'Não foi possível alterar o prato');
  }
  if (!data) throw new ServiceError(404, 'Prato não encontrado');
  return data as Dish;
}

interface NewDishRow {
  category: DishCategory;
  name: string;
  lactose: boolean;
  gluten: boolean;
  animal_origin: boolean;
}

// Os pratos de um cardápio salvo, uma linha por (seção, nome) — repetir a
// mesma chave no mesmo insert faria o Postgres recusar o lote.
export function dishesOfMenu(entries: CreateMenuEntryInput[], fixedItems: string[] = []) {
  const rows = new Map<string, NewDishRow>();
  const add = (
    category: DishCategory,
    name: string | null | undefined,
    flags: Partial<Pick<NewDishRow, 'lactose' | 'gluten' | 'animal_origin'>> = {}
  ) => {
    const trimmed = name?.trim().replace(/\s+/g, ' ') ?? '';
    const key = normalizeText(trimmed);
    if (trimmed.length < 2 || !key || rows.has(`${category}|${key}`)) return;
    rows.set(`${category}|${key}`, {
      category,
      name: trimmed,
      lactose: flags.lactose ?? false,
      gluten: flags.gluten ?? false,
      animal_origin: flags.animal_origin ?? false,
    });
  };

  for (const entry of entries) {
    add('carne', entry.mainDish, entry.itemFlags?.main_dish);
    add('guarnicao', entry.garnish, entry.itemFlags?.garnish);
    add('salada', entry.salads);
    add('sobremesa', entry.dessert);
    for (const item of entry.fixedItems ?? []) add('fixo', item);
  }
  for (const item of fixedItems) add('fixo', item);
  return [...rows.values()];
}

/**
 * Prato novo digitado no cardápio entra no catálogo, com as marcações com
 * que foi salvo, para aparecer na lista da próxima vez. O que já está no
 * catálogo fica como está (mesmo desativado: quem desativou não quer o
 * prato de volta na lista). Nunca derruba o salvamento do cardápio — o
 * cardápio já foi gravado; uma falha aqui só fica no log.
 */
export async function registerDishes(rows: NewDishRow[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    const { error } = await supabase
      .from('dishes')
      .upsert(rows, { onConflict: 'category,name_key', ignoreDuplicates: true });
    if (error) console.error('Erro ao cadastrar pratos novos do cardápio:', error);
  } catch (err) {
    console.error('Erro ao cadastrar pratos novos do cardápio:', err);
  }
}
