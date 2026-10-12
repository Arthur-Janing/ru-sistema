import { describe, expect, it } from 'vitest';
import { buildCsv } from './csv';

// RF13 Exportação de Dados — csvField (interno) é testado indiretamente via
// buildCsv, que é o que os services realmente chamam.

const BOM = '﻿';

function stripBom(csv: string): string[] {
  return csv.replace(new RegExp(`^${BOM}`), '').split('\r\n');
}

describe('buildCsv', () => {
  it('monta cabeçalho e linhas na ordem das colunas informadas', () => {
    const csv = buildCsv(
      ['id', 'rating'],
      [
        { id: '1', rating: 5 },
        { id: '2', rating: 3 },
      ]
    );

    const lines = stripBom(csv);
    expect(lines[0]).toBe('id,rating');
    expect(lines[1]).toBe('1,5');
    expect(lines[2]).toBe('2,3');
  });

  it('trata null/undefined como campo vazio', () => {
    const csv = buildCsv(['comment'], [{ comment: null }, { comment: undefined }]);
    const lines = stripBom(csv);
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe('');
  });

  it('envolve em aspas e escapa aspas internas quando o valor tem vírgula, aspas ou quebra de linha', () => {
    const csv = buildCsv(
      ['comment'],
      [{ comment: 'ótimo, recomendo "muito"' }, { comment: 'linha 1\nlinha 2' }]
    );
    const lines = stripBom(csv);
    expect(lines[1]).toBe('"ótimo, recomendo ""muito"""');
    expect(lines[2]).toBe('"linha 1\nlinha 2"');
  });

  it('neutraliza texto que a planilha executaria como fórmula (injeção de CSV)', () => {
    const csv = buildCsv(
      ['comment'],
      [
        { comment: '=HYPERLINK("http://x")' },
        { comment: '+1+1' },
        { comment: '-cmd' },
        { comment: '@SUM(A1)' },
        { comment: 'texto normal' },
      ]
    );
    const lines = stripBom(csv);
    expect(lines[1]).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(lines[2]).toBe("'+1+1");
    expect(lines[3]).toBe("'-cmd");
    expect(lines[4]).toBe("'@SUM(A1)");
    expect(lines[5]).toBe('texto normal');
  });

  it('não altera números (contagens), só strings', () => {
    const csv = buildCsv(['n'], [{ n: -1 }, { n: 0 }]);
    const lines = stripBom(csv);
    expect(lines[1]).toBe('-1');
    expect(lines[2]).toBe('0');
  });

  it('inclui o BOM no início, para o Excel reconhecer UTF-8', () => {
    const csv = buildCsv(['id'], [{ id: '1' }]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });
});
