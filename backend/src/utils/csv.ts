// Escapa um campo para CSV (RFC 4180): envolve em aspas se contiver vírgula,
// aspas ou quebra de linha, dobrando aspas internas.
function csvField(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  const str = String(value);

  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

// Monta um CSV (RF13 — Exportação de Dados) a partir de uma lista de colunas
// e linhas (objetos). Inclui BOM no início para o Excel reconhecer UTF-8
// corretamente (evita quebrar acentuação nos comentários).
export function buildCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const header = columns.join(',');
  const body = rows.map((row) => columns.map((col) => csvField(row[col])).join(','));

  return '﻿' + [header, ...body].join('\r\n') + '\r\n';
}
