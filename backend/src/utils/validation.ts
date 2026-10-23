import { MEALS, Meal, MenuItemFlags, NutritionInfo } from '../types/menu';
import { ADMIN_PERMISSIONS, AdminPermission, USER_ROLES, UserRole } from '../types/profile';

// Validações de input compartilhadas entre menu e avaliações.

export function isValidMeal(meal: unknown): meal is Meal {
  return (MEALS as readonly unknown[]).includes(meal);
}

export function isValidRole(role: unknown): role is UserRole {
  return (USER_ROLES as readonly unknown[]).includes(role);
}

// Lista de abas liberadas para a nutricionista (RF12): só códigos conhecidos,
// sem repetição. Lista vazia é válida (nenhuma aba).
export function isValidPermissionList(value: unknown): value is AdminPermission[] {
  return (
    Array.isArray(value) &&
    value.every((p) => (ADMIN_PERMISSIONS as readonly unknown[]).includes(p)) &&
    new Set(value).size === value.length
  );
}

// Data de calendário real no formato YYYY-MM-DD. Só o regex deixaria passar
// "2026-02-31" ou "2026-13-01", que o Postgres recusa — e isso virava 500 em
// vez de 400 nas rotas de cardápio, avaliação e relatório.
export function isValidDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;

// E-mail "com cara de e-mail": o Supabase Auth valida de verdade; aqui só
// barramos lixo óbvio (objeto, número, texto sem @) antes de chamar o Auth.
export function isValidEmail(email: unknown): email is string {
  return (
    typeof email === 'string' &&
    email.length <= MAX_EMAIL_LENGTH &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  );
}

// Nome exibido no painel (profiles.name): texto não vazio e curto.
export function normalizeName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= MAX_NAME_LENGTH ? trimmed : null;
}

// Campo de texto opcional (acompanhamentos, sobremesa): ausente/null/vazio
// vira null; qualquer coisa que não seja string curta é inválida (undefined).
export function optionalShortText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

// Itens fixos do cardápio (lista padrão em PUT /menu/settings e a lista
// ajustada de uma refeição em POST /menu): ausente/null vira null; lista de
// textos curtos e não vazios vira a lista com cada item aparado; qualquer
// outra coisa (não é lista, item vazio, item longo demais, lista grande
// demais) é inválida (undefined). Lista vazia é válida: "sem itens fixos
// nesta refeição" (café da manhã, por exemplo).
export function normalizeFixedItems(
  value: unknown,
  maxItems: number,
  maxLength: number
): string[] | null | undefined {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > maxItems) return undefined;

  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > maxLength) return undefined;
    const trimmed = item.trim();
    if (trimmed === '') return undefined;
    items.push(trimmed);
  }
  return items;
}

export function isValidRating(rating: unknown): rating is number {
  return typeof rating === 'number' && Number.isInteger(rating) && rating >= 1 && rating <= 5;
}

const NUTRITION_NUMBER_FIELDS = ['calorias', 'proteinas', 'carboidratos', 'gorduras'] as const;
const NUTRITION_KEYS: readonly string[] = [...NUTRITION_NUMBER_FIELDS, 'alergenos'];
const NUTRITION_MAX_VALUE = 100000; // limite de sanidade, não um valor nutricional real
const NUTRITION_MAX_ALLERGENS = 20;
const NUTRITION_MAX_ALLERGEN_LENGTH = 50;

// Informação nutricional opcional do cardápio (RF01/RF02, coluna jsonb).
// Objeto simples só com as chaves conhecidas: números finitos >= 0 e
// alergenos como lista de textos curtos e não vazios. Sem isso o jsonb
// aceitaria qualquer coisa que chegasse no body.
export function isValidNutritionInfo(value: unknown): value is NutritionInfo {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const info = value as Record<string, unknown>;

  if (Object.keys(info).some((key) => !NUTRITION_KEYS.includes(key))) {
    return false;
  }

  for (const field of NUTRITION_NUMBER_FIELDS) {
    const amount = info[field];
    if (amount === undefined) continue;

    if (
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > NUTRITION_MAX_VALUE
    ) {
      return false;
    }
  }

  const allergens = info.alergenos;
  if (allergens !== undefined) {
    if (
      !Array.isArray(allergens) ||
      allergens.length > NUTRITION_MAX_ALLERGENS ||
      allergens.some(
        (item) =>
          typeof item !== 'string' ||
          item.trim() === '' ||
          item.length > NUTRITION_MAX_ALLERGEN_LENGTH
      )
    ) {
      return false;
    }
  }

  return true;
}

// "Contém lácteos / glúten" por item e "origem animal" na guarnição (RF01,
// coluna jsonb item_flags): só as chaves conhecidas, cada uma com todos os
// seus booleanos — meio declarado não serve, o cardápio mostra sim/não.
function hasExactBooleanKeys(value: unknown, keys: readonly string[]): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const present = Object.keys(obj);
  return (
    present.length === keys.length &&
    keys.every((key) => present.includes(key) && typeof obj[key] === 'boolean')
  );
}

export function isValidMenuItemFlags(value: unknown): value is MenuItemFlags {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const flags = value as Record<string, unknown>;

  if (Object.keys(flags).some((key) => key !== 'main_dish' && key !== 'garnish')) return false;
  if (flags.main_dish !== undefined && !hasExactBooleanKeys(flags.main_dish, ['lactose', 'gluten']))
    return false;
  if (
    flags.garnish !== undefined &&
    !hasExactBooleanKeys(flags.garnish, ['lactose', 'gluten', 'animal_origin'])
  )
    return false;

  return true;
}

export function isValidPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 8;
}
