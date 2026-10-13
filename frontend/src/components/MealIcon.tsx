import { Coffee, Moon, Utensils } from 'lucide-react';
import type { Meal } from '../types';

const ICONS = { cafe: Coffee, almoco: Utensils, jantar: Moon } as const;

// Ícone de cada refeição — mesmo mapeamento no Cardápio e no admin.
export function MealIcon({ meal, size = 16 }: { meal: Meal; size?: number }) {
  const Icon = ICONS[meal];
  return <Icon size={size} aria-hidden="true" />;
}
