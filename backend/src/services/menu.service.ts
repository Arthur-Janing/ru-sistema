import { supabase } from '../lib/supabase';
import { CreateMenuEntryInput, MenuEntry } from '../types/menu';
import { ServiceError } from '../utils/service-error';

// RF01/RF02 — cria ou atualiza (upsert por data+refeição) uma entrada de cardápio.
export async function upsertMenuEntry(
  input: CreateMenuEntryInput,
  createdById: string
): Promise<MenuEntry> {
  const { data, error } = await supabase
    .from('menu_entries')
    .upsert(
      {
        date: input.date,
        meal: input.meal,
        main_dish: input.mainDish,
        sides: input.sides ?? null,
        dessert: input.dessert ?? null,
        nutrition_info: input.nutritionInfo ?? null,
        created_by_id: createdById,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'date,meal' }
    )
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
  const rows = inputs.map((input) => ({
    date: input.date,
    meal: input.meal,
    main_dish: input.mainDish,
    sides: input.sides ?? null,
    dessert: input.dessert ?? null,
    nutrition_info: input.nutritionInfo ?? null,
    created_by_id: createdById,
    updated_at: updatedAt,
  }));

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
    console.error('Erro ao remover entrada de cardápio:', error);
    throw new ServiceError(500, 'Não foi possível remover a entrada de cardápio');
  }

  return data;
}
