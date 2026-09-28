import { describe, expect, it } from 'vitest';
import { fitWithin, MAX_SIDE } from './images';

// Redução da foto no aparelho antes do envio (o resto depende de canvas,
// que não existe no ambiente de teste).

describe('fitWithin', () => {
  it('reduz foto grande mantendo a proporção', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: MAX_SIDE, height: 1200 }); // celular, paisagem
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: MAX_SIDE }); // retrato
  });

  it('nunca amplia imagem pequena', () => {
    expect(fitWithin(640, 480)).toEqual({ width: 640, height: 480 });
  });
});
