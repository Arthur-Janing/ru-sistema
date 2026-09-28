import { MEALS, Meal, NutritionInfo } from '../types/menu';
import { UserRole } from '../types/profile';

// Validações de input compartilhadas entre menu e reviews (antes duplicadas
// em routes/menu.ts e routes/reviews.ts).

export function isValidMeal(meal: unknown): meal is Meal {
  return (MEALS as readonly unknown[]).includes(meal);
}

export function isValidRole(role: unknown): role is UserRole {
  return role === 'admin' || role === 'usuario';
}

export function isValidDate(date: unknown): date is string {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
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

export function isValidPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 8;
}
