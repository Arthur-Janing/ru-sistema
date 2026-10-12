import type { MenuEntry, MenuSettings } from '../types';

// RF03 — cardápio consultável sem rede. O app (PWA) abre offline porque o
// service worker guarda a "casca", mas o cardápio vem da API: aqui guardamos
// no navegador a última resposta de cada semana consultada, e a tela mostra
// esse cardápio (avisando de quando ele é) quando a API não responde.
// Só leitura pública; nada sensível fica no aparelho.

const KEY = 'ru_sistema_menu_cache';
// semanas guardadas (as mais consultadas recentemente); o resto sai
const MAX_WEEKS = 6;

export interface CachedWeek {
  savedAt: string; // ISO completo (data e hora)
  entries: MenuEntry[];
}

type CacheShape = Record<string, CachedWeek>; // chave: segunda-feira da semana (YYYY-MM-DD)

function read(): CacheShape {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CacheShape) : {};
  } catch {
    return {};
  }
}

function write(cache: CacheShape) {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // sem localStorage (aba anônima cheia, bloqueio): só não guarda
  }
}

export function saveWeekCache(weekFrom: string, entries: MenuEntry[], now = new Date()): void {
  const cache = read();
  cache[weekFrom] = { savedAt: now.toISOString(), entries };

  const keys = Object.keys(cache).sort(
    (a, b) => new Date(cache[b].savedAt).getTime() - new Date(cache[a].savedAt).getTime()
  );
  for (const key of keys.slice(MAX_WEEKS)) delete cache[key];

  write(cache);
}

export function loadWeekCache(weekFrom: string): CachedWeek | null {
  const week = read()[weekFrom];
  if (!week || !Array.isArray(week.entries) || typeof week.savedAt !== 'string') return null;
  return week;
}

// Configurações do cardápio (itens fixos, nutricionista, aviso) — guardadas
// junto, para a tela offline mostrar o quadro completo.
const SETTINGS_KEY = 'ru_sistema_menu_settings';

export function saveMenuSettingsCache(settings: MenuSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // sem localStorage: só não guarda
  }
}

export function loadMenuSettingsCache(): MenuSettings | null {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isMenuSettings(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function isMenuSettings(value: unknown): value is MenuSettings {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    Array.isArray(s.fixedItems) &&
    typeof s.nutritionist === 'string' &&
    typeof s.notice === 'string'
  );
}

export function formatSavedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${day} às ${time}`;
}
