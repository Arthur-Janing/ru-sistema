import { describe, expect, it } from 'vitest';
import type { Dish } from '../types';
import {
  activeNamesByUse,
  categoryFlags,
  findDish,
  normalizeDishName,
  searchDishes,
  usesLabel,
} from './dishes';

function dish(name: string, overrides: Partial<Dish> = {}): Dish {
  return {
    id: name,
    category: 'carne',
    name,
    lactose: false,
    gluten: false,
    animal_origin: false,
    active: true,
    updated_at: '2026-11-03T12:00:00Z',
    ...overrides,
  };
}

const CATALOG: Dish[] = [
  dish('Frango assado c/ ervas'),
  dish('Almôndegas ao molho pomodoro', { gluten: true }),
  dish('Filé de frango grelhado ao molho branco', { lactose: true }),
  dish('Frango xadrez'),
  dish('Strogonoff de frango cremoso', { active: false }),
  dish('Macarrão ao molho pesto', { category: 'guarnicao' }),
];

describe('catálogo de pratos', () => {
  it('normaliza como a chave do banco: sem acento, minúsculas, um espaço', () => {
    expect(normalizeDishName('  ALMÔNDEGAS  ao molho  ')).toBe('almondegas ao molho');
    expect(normalizeDishName('Frango à parmegiana c/ ervas')).toBe('frango a parmegiana c ervas');
  });

  it('busca sem acento e por pedaço de cada palavra, só ativos da seção', () => {
    expect(searchDishes(CATALOG, 'carne', 'almondegas').map((d) => d.name)).toEqual([
      'Almôndegas ao molho pomodoro',
    ]);
    expect(searchDishes(CATALOG, 'carne', 'fran ervas').map((d) => d.name)).toEqual([
      'Frango assado c/ ervas',
    ]);
    // desativado e de outra seção ficam de fora
    expect(searchDishes(CATALOG, 'carne', 'molho').map((d) => d.name)).not.toContain(
      'Macarrão ao molho pesto'
    );
    expect(searchDishes(CATALOG, 'carne', 'strogonoff')).toEqual([]);
  });

  it('põe primeiro quem começa pelo texto, depois quem tem uma palavra começando por ele', () => {
    expect(searchDishes(CATALOG, 'carne', 'frango').map((d) => d.name)).toEqual([
      'Frango assado c/ ervas',
      'Frango xadrez',
      'Filé de frango grelhado ao molho branco',
    ]);
  });

  it('sem uso registrado, a seção inteira em ordem alfabética', () => {
    expect(searchDishes(CATALOG, 'carne', '  ').map((d) => d.name)).toEqual([
      'Almôndegas ao molho pomodoro',
      'Filé de frango grelhado ao molho branco',
      'Frango assado c/ ervas',
      'Frango xadrez',
    ]);
  });

  it('os mais usados no cardápio vêm primeiro (empate em ordem alfabética)', () => {
    const used = CATALOG.map((d) =>
      d.name === 'Frango xadrez'
        ? { ...d, uses: 12 }
        : d.name === 'Filé de frango grelhado ao molho branco'
          ? { ...d, uses: 3 }
          : d
    );
    expect(searchDishes(used, 'carne', '').map((d) => d.name)).toEqual([
      'Frango xadrez',
      'Filé de frango grelhado ao molho branco',
      'Almôndegas ao molho pomodoro',
      'Frango assado c/ ervas',
    ]);
    // com texto: primeiro quem começa por ele, e dentro do grupo, o mais usado
    expect(searchDishes(used, 'carne', 'frango').map((d) => d.name)).toEqual([
      'Frango xadrez',
      'Frango assado c/ ervas',
      'Filé de frango grelhado ao molho branco',
    ]);
    expect(activeNamesByUse(used, 'carne')[0]).toBe('Frango xadrez');
    expect(usesLabel(12)).toBe('12 vezes no cardápio');
    expect(usesLabel(1)).toBe('1 vez no cardápio');
    expect(usesLabel(0)).toBeNull();
  });

  it('acha o prato pelo nome exato, ignorando acento e maiúsculas', () => {
    expect(findDish(CATALOG, 'carne', 'almondegas AO molho pomodoro')?.gluten).toBe(true);
    expect(findDish(CATALOG, 'guarnicao', 'Frango xadrez')).toBeUndefined();
    expect(findDish(CATALOG, 'carne', '')).toBeUndefined();
  });

  it('cada seção declara as marcações do quadro do RU', () => {
    expect(categoryFlags('carne')).toEqual(['lactose', 'gluten']);
    expect(categoryFlags('guarnicao')).toEqual(['lactose', 'gluten', 'animal_origin']);
    expect(categoryFlags('salada')).toEqual([]);
  });
});
