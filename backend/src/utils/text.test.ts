import { describe, expect, it } from 'vitest';
import { normalizeText } from './text';

describe('normalizeText', () => {
  it('normaliza: minúsculas, sem acento, pontuação vira espaço', () => {
    expect(normalizeText('Arroz FRIO!!  Feijão… salgadíssimo')).toBe(
      'arroz frio feijao salgadissimo'
    );
  });

  it('texto só com pontuação vira vazio', () => {
    expect(normalizeText('  ...  ')).toBe('');
  });
});
