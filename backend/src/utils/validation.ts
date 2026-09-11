import { Meal } from '../types/menu';
import { UserRole } from '../types/profile';

// Validações de input compartilhadas entre menu e reviews (antes duplicadas
// em routes/menu.ts e routes/reviews.ts).

export function isValidMeal(meal: unknown): meal is Meal {
  return meal === 'almoco' || meal === 'jantar';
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

export function isValidPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 8;
}
