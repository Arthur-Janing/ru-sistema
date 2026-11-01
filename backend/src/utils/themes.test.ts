import { describe, expect, it } from 'vitest';
import { excerpt, matchesKeyword, normalizeText, themesOf } from './themes';

const THEMES = [
  { id: 'temp', keywords: ['fria', 'frio', 'gelad', 'esfri'] },
  { id: 'sal', keywords: ['salgad', 'sem sal'] },
  { id: 'ponto', keywords: ['carne dura', 'duro', 'cru'] },
  { id: 'fila', keywords: ['fila', 'demor'] },
];

describe('temas dos comentários (regras locais)', () => {
  it('normaliza: minúsculas, sem acento, pontuação vira espaço', () => {
    expect(normalizeText('Arroz FRIO!!  Feijão… salgadíssimo')).toBe(
      'arroz frio feijao salgadissimo'
    );
  });

  it('casa com o começo da palavra, inclusive frase', () => {
    expect(themesOf('A comida veio GELADA e salgada', THEMES)).toEqual(['temp', 'sal']);
    expect(themesOf('Feijão sem sal', THEMES)).toEqual(['sal']);
    expect(themesOf('Fila enorme, demorou 40 minutos', THEMES)).toEqual(['fila']);
    expect(themesOf('A sopa esfriou rápido', THEMES)).toEqual(['temp']);
  });

  it('não casa com o meio de outra palavra', () => {
    expect(matchesKeyword(normalizeText('arrepiofrio'), 'frio')).toBe(false);
    // "dura" sozinho pegaria "durante": por isso a frase "carne dura"
    expect(themesOf('Estava ótimo durante a semana', THEMES)).toEqual([]);
    expect(themesOf('A carne dura demais', THEMES)).toEqual(['ponto']);
  });

  it('sem tema reconhecido, lista vazia', () => {
    expect(themesOf('Gostaria de mais frutas', THEMES)).toEqual([]);
    expect(themesOf('', THEMES)).toEqual([]);
  });

  it('trecho de exemplo corta no fim de uma palavra', () => {
    const long = 'palavra '.repeat(40);
    const cut = excerpt(long, 50);
    expect(cut.length).toBeLessThanOrEqual(51);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut).not.toMatch(/palav…$/);
    expect(excerpt('curto')).toBe('curto');
  });
});
