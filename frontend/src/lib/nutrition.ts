import type { NutritionInfo } from '../types';

// Informação nutricional opcional do cardápio (RF01/RF02/RF03): converte o que
// o admin digita no formulário em NutritionInfo e formata o que o Cardápio
// mostra. Funções puras, sem I/O.

export interface NutritionFormFields {
  calorias: string;
  proteinas: string;
  carboidratos: string;
  gorduras: string;
  alergenos: string; // texto livre separado por vírgula ou ponto e vírgula
}

export const emptyNutritionFields: NutritionFormFields = {
  calorias: '',
  proteinas: '',
  carboidratos: '',
  gorduras: '',
  alergenos: '',
};

const NUMBER_FIELDS = [
  ['calorias', 'Calorias'],
  ['proteinas', 'Proteínas'],
  ['carboidratos', 'Carboidratos'],
  ['gorduras', 'Gorduras'],
] as const;

// Aceita vírgula ou ponto como separador decimal ("12,5" e "12.5").
function parseAmount(raw: string): number {
  return Number(raw.trim().replace(',', '.'));
}

export function parseAllergens(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of text.split(/[,;]/)) {
    const item = part.trim();
    const key = item.toLowerCase();
    if (item !== '' && !seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }

  return result;
}

// Campos vazios são omitidos; se nada foi preenchido, devolve info undefined
// (a entrada do cardápio fica sem informação nutricional).
export function parseNutritionForm(fields: NutritionFormFields): {
  info?: NutritionInfo;
  error?: string;
} {
  const info: NutritionInfo = {};

  for (const [key, label] of NUMBER_FIELDS) {
    const raw = fields[key].trim();
    if (raw === '') continue;

    const amount = parseAmount(raw);
    if (!Number.isFinite(amount) || amount < 0) {
      return { error: `${label}: informe um número maior ou igual a zero.` };
    }
    info[key] = amount;
  }

  const allergens = parseAllergens(fields.alergenos);
  if (allergens.length > 0) {
    info.alergenos = allergens;
  }

  return Object.keys(info).length > 0 ? { info } : {};
}

// Caminho de volta: o que está gravado vira os campos do formulário (o painel
// abre uma refeição já cadastrada para editar). Ponto como separador decimal —
// é o que o <input type="number"> aceita.
export function nutritionFormFields(info: NutritionInfo | null | undefined): NutritionFormFields {
  if (!info) return { ...emptyNutritionFields };
  const amount = (value: number | undefined) => (value == null ? '' : String(value));
  return {
    calorias: amount(info.calorias),
    proteinas: amount(info.proteinas),
    carboidratos: amount(info.carboidratos),
    gorduras: amount(info.gorduras),
    alergenos: (info.alergenos ?? []).join(', '),
  };
}

function formatAmount(value: number): string {
  return String(value).replace('.', ',');
}

// "650 kcal · P 30 g · C 80 g · G 20 g" — null quando não há nenhum valor.
export function formatNutritionSummary(info: NutritionInfo | null | undefined): string | null {
  if (!info) return null;

  const parts: string[] = [];
  if (info.calorias !== undefined) parts.push(`${formatAmount(info.calorias)} kcal`);
  if (info.proteinas !== undefined) parts.push(`P ${formatAmount(info.proteinas)} g`);
  if (info.carboidratos !== undefined) parts.push(`C ${formatAmount(info.carboidratos)} g`);
  if (info.gorduras !== undefined) parts.push(`G ${formatAmount(info.gorduras)} g`);

  return parts.length > 0 ? parts.join(' · ') : null;
}

export function formatAllergens(info: NutritionInfo | null | undefined): string | null {
  return info?.alergenos && info.alergenos.length > 0 ? info.alergenos.join(', ') : null;
}
