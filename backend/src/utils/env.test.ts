import { afterEach, describe, expect, it, vi } from 'vitest';
import { positiveIntFromEnv } from './env';

const NAME = 'TESTE_LIMITE_QUALQUER';

afterEach(() => {
  delete process.env[NAME];
  vi.restoreAllMocks();
});

describe('positiveIntFromEnv', () => {
  it('usa o padrão quando a variável não existe ou está vazia', () => {
    expect(positiveIntFromEnv(NAME, 500)).toBe(500);
    process.env[NAME] = '  ';
    expect(positiveIntFromEnv(NAME, 500)).toBe(500);
  });

  it('lê um inteiro positivo', () => {
    process.env[NAME] = '1200';
    expect(positiveIntFromEnv(NAME, 500)).toBe(1200);
  });

  it.each(['0', '-5', '2.5', 'muito', '1e'])(
    'valor inválido "%s" volta ao padrão e avisa',
    (raw) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      process.env[NAME] = raw;
      expect(positiveIntFromEnv(NAME, 500)).toBe(500);
      expect(warn).toHaveBeenCalledOnce();
    }
  );
});
