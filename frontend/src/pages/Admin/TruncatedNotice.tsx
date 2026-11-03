import { TriangleAlert } from 'lucide-react';

// Teto de linhas da lista e do CSV (backend, evaluations.service MAX_ROWS).
// O dashboard não tem teto: agrega no banco.
export const LIST_ROW_LIMIT = 5000;

const MESSAGES = {
  lista: `Este período tem mais de ${LIST_ROW_LIMIT.toLocaleString('pt-BR')} avaliações: a lista mostra só as mais recentes. Encurte o período para ver todas.`,
  csv: `O CSV saiu só com as ${LIST_ROW_LIMIT.toLocaleString('pt-BR')} avaliações mais recentes do período. Exporte em partes menores (por mês, por exemplo) para ter todas.`,
} as const;

// RF10/RF13 — avisa quando a lista ou o CSV vieram cortados no teto, em vez
// de mostrar uma parte do período como se fosse tudo.
export function TruncatedNotice({ what }: { what: keyof typeof MESSAGES }) {
  return (
    <p className="notice" role="status">
      <TriangleAlert size={18} />
      {MESSAGES[what]}
    </p>
  );
}
