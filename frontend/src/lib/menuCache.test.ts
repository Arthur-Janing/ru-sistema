// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { MenuEntry } from '../types';
import {
  formatSavedAt,
  loadMenuSettingsCache,
  loadWeekCache,
  saveMenuSettingsCache,
  saveWeekCache,
} from './menuCache';

// RF03 — cardápio visto por último fica no aparelho para consulta sem rede.

function entry(date: string): MenuEntry {
  return {
    id: `e-${date}`,
    date,
    meal: 'almoco',
    main_dish: 'Arroz e feijão',
    sides: null,
    garnish: null,
    salads: null,
    dessert: null,
    item_flags: null,
    fixed_items: null,
    nutrition_info: null,
    created_by_id: null,
    updated_at: '2026-10-05T12:00:00Z',
  };
}

describe('menuCache', () => {
  beforeEach(() => localStorage.clear());

  it('guarda e devolve a semana com a hora em que foi salva', () => {
    saveWeekCache('2026-10-12', [entry('2026-10-12')], new Date('2026-10-12T11:30:00'));

    expect(loadWeekCache('2026-10-12')).toEqual({
      savedAt: new Date('2026-10-12T11:30:00').toISOString(),
      entries: [entry('2026-10-12')],
    });
    expect(loadWeekCache('2026-10-19')).toBeNull();
  });

  it('mantém só as 6 semanas mais recentes', () => {
    for (let i = 0; i < 8; i += 1) {
      saveWeekCache(`semana-${i}`, [], new Date(2026, 0, 1 + i));
    }
    expect(loadWeekCache('semana-0')).toBeNull();
    expect(loadWeekCache('semana-1')).toBeNull();
    expect(loadWeekCache('semana-2')).not.toBeNull();
    expect(loadWeekCache('semana-7')).not.toBeNull();
  });

  it('ignora conteúdo corrompido no localStorage', () => {
    localStorage.setItem('ru_sistema_menu_cache', '{nope');
    expect(loadWeekCache('2026-10-12')).toBeNull();
    saveWeekCache('2026-10-12', [], new Date());
    expect(loadWeekCache('2026-10-12')?.entries).toEqual([]);
  });

  it('formata a hora de gravação em pt-BR', () => {
    expect(formatSavedAt(new Date(2026, 9, 12, 11, 5).toISOString())).toBe('12/10 às 11:05');
    expect(formatSavedAt('lixo')).toBe('');
  });
});

describe('menuCache — configurações do cardápio', () => {
  beforeEach(() => localStorage.clear());

  it('guarda e devolve itens fixos, nutricionista e aviso', () => {
    const settings = { fixedItems: ['Arroz'], nutritionist: 'Fulana CRN 1', notice: 'Aviso' };
    saveMenuSettingsCache(settings);
    expect(loadMenuSettingsCache()).toEqual(settings);
  });

  it('ignora conteúdo que não tem a forma esperada', () => {
    localStorage.setItem('ru_sistema_menu_settings', JSON.stringify({ fixedItems: 'x' }));
    expect(loadMenuSettingsCache()).toBeNull();
  });
});
