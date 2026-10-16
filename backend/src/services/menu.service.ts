import { supabase } from '../lib/supabase';
import { CreateMenuEntryInput, MenuEntry, MenuSettings } from '../types/menu';
import { INVALID_ID, ServiceError } from '../utils/service-error';

// Chaves em app_settings (sql/015) das configurações do cardápio.
const SETTING_KEYS = {
  fixedItems: 'cardapio_itens_fixos',
  nutritionist: 'cardapio_nutricionista',
  notice: 'cardapio_aviso',
} as const;

const DEFAULT_SETTINGS: MenuSettings = {
  fixedItems: ['Arroz branco', 'Arroz integral', 'Feijão', 'Proteína vegetal'],
  nutritionist: '',
  notice: 'Cardápio sujeito a alteração.',
};

// Linha do banco como vai pro upsert (colunas da tabela menu_entries).
function toRow(input: CreateMenuEntryInput, createdById: string, updatedAt: string) {
  return {
    date: input.date,
    meal: input.meal,
    main_dish: input.mainDish,
    sides: input.sides ?? null,
    garnish: input.garnish ?? null,
    salads: input.salads ?? null,
    dessert: input.dessert ?? null,
    item_flags: input.itemFlags ?? null,
    fixed_items: input.fixedItems ?? null,
    nutrition_info: input.nutritionInfo ?? null,
    created_by_id: createdById,
    updated_at: updatedAt,
  };
}

// RF03 — configurações públicas do cardápio; o que não está gravado cai no
// padrão (o quadro atual do RU).
export async function getMenuSettings(): Promise<MenuSettings> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', Object.values(SETTING_KEYS));

  if (error) {
    console.error('Erro ao consultar configurações do cardápio:', error);
    throw new ServiceError(500, 'Não foi possível consultar as configurações do cardápio');
  }

  const byKey = new Map((data ?? []).map((row) => [row.key as string, row.value as unknown]));
  const fixedItems = byKey.get(SETTING_KEYS.fixedItems);
  const nutritionist = byKey.get(SETTING_KEYS.nutritionist);
  const notice = byKey.get(SETTING_KEYS.notice);

  return {
    fixedItems: Array.isArray(fixedItems)
      ? fixedItems.filter((item): item is string => typeof item === 'string')
      : DEFAULT_SETTINGS.fixedItems,
    nutritionist: typeof nutritionist === 'string' ? nutritionist : DEFAULT_SETTINGS.nutritionist,
    notice: typeof notice === 'string' ? notice : DEFAULT_SETTINGS.notice,
  };
}

// RF01/RF02 — grava as três configurações de uma vez (upsert por chave).
export async function updateMenuSettings(settings: MenuSettings): Promise<MenuSettings> {
  const updatedAt = new Date().toISOString();
  const { error } = await supabase.from('app_settings').upsert([
    { key: SETTING_KEYS.fixedItems, value: settings.fixedItems, updated_at: updatedAt },
    { key: SETTING_KEYS.nutritionist, value: settings.nutritionist, updated_at: updatedAt },
    { key: SETTING_KEYS.notice, value: settings.notice, updated_at: updatedAt },
  ]);

  if (error) {
    console.error('Erro ao salvar configurações do cardápio:', error);
    throw new ServiceError(500, 'Não foi possível salvar as configurações do cardápio');
  }

  return settings;
}

// RF01/RF02 — cria ou atualiza (upsert por data+refeição) uma entrada de cardápio.
export async function upsertMenuEntry(
  input: CreateMenuEntryInput,
  createdById: string
): Promise<MenuEntry> {
  const { data, error } = await supabase
    .from('menu_entries')
    .upsert(toRow(input, createdById, new Date().toISOString()), { onConflict: 'date,meal' })
    .select()
    .single();

  if (error || !data) {
    console.error('Erro ao criar/atualizar cardápio:', error);
    throw new ServiceError(500, 'Não foi possível salvar a entrada de cardápio');
  }

  return data;
}

// RF01/RF02 — cadastra/atualiza várias refeições numa só ida ao banco (a
// semana inteira do painel). Um único upsert: ou grava tudo ou nada.
export async function upsertMenuEntries(
  inputs: CreateMenuEntryInput[],
  createdById: string
): Promise<MenuEntry[]> {
  const updatedAt = new Date().toISOString();
  const rows = inputs.map((input) => toRow(input, createdById, updatedAt));

  const { data, error } = await supabase
    .from('menu_entries')
    .upsert(rows, { onConflict: 'date,meal' })
    .select();

  if (error) {
    console.error('Erro ao salvar cardápio em lote:', error);
    throw new ServiceError(500, 'Não foi possível salvar o cardápio da semana');
  }

  return data ?? [];
}

// RF04 — consulta de cardápio para um único dia.
export async function findMenuByDate(date: string): Promise<MenuEntry[]> {
  const { data, error } = await supabase
    .from('menu_entries')
    .select('*')
    .eq('date', date)
    .order('meal', { ascending: true });

  if (error) {
    console.error('Erro ao consultar cardápio por data:', error);
    throw new ServiceError(500, 'Não foi possível consultar o cardápio');
  }

  return data ?? [];
}

// RF03 — consulta de cardápio por intervalo (usado para popular a grade semanal).
export async function findMenuByRange(from: string, to: string): Promise<MenuEntry[]> {
  const { data, error } = await supabase
    .from('menu_entries')
    .select('*')
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: true })
    .order('meal', { ascending: true });

  if (error) {
    console.error('Erro ao consultar cardápio por intervalo:', error);
    throw new ServiceError(500, 'Não foi possível consultar o cardápio');
  }

  return data ?? [];
}

// RF15 — devolve a data/hora da última publicação/atualização de cardápio,
// para o frontend detectar (via polling) quando avisar sobre um cardápio novo.
export async function getLatestMenuUpdate(): Promise<string | null> {
  const { data, error } = await supabase
    .from('menu_entries')
    .select('updated_at')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Erro ao consultar última atualização de cardápio:', error);
    throw new ServiceError(500, 'Não foi possível consultar a última atualização do cardápio');
  }

  return data?.updated_at ?? null;
}

// Remove uma entrada de cardápio. Devolve null se o id não existir.
export async function deleteMenuEntry(id: string): Promise<MenuEntry | null> {
  const { data, error } = await supabase
    .from('menu_entries')
    .delete()
    .eq('id', id)
    .select()
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) return null;
    console.error('Erro ao remover entrada de cardápio:', error);
    throw new ServiceError(500, 'Não foi possível remover a entrada de cardápio');
  }

  return data;
}
