import { describe, expect, it } from 'vitest';
import { formatDatePtBr, formatWeekdayLong, toISO, weekRange } from './dates';

// Funções puras usadas em Cardápio/Avaliar/Admin (RF03/RF04) — sem I/O,
// então dá pra testar direto sem mock nem ambiente de DOM.

describe('toISO', () => {
  it('formata uma Date em YYYY-MM-DD com zero à esquerda', () => {
    expect(toISO(new Date(2026, 0, 5))).toBe('2026-01-05'); // mês 0 = janeiro
    expect(toISO(new Date(2026, 8, 10))).toBe('2026-09-10');
  });
});

describe('weekRange', () => {
  it('devolve segunda a domingo da semana que contém a data (RU abre todos os dias)', () => {
    // 2026-09-10 é uma quinta-feira
    const { from, to, days } = weekRange('2026-09-10');
    expect(from).toBe('2026-09-07'); // segunda
    expect(to).toBe('2026-09-13'); // domingo
    expect(days).toEqual([
      '2026-09-07',
      '2026-09-08',
      '2026-09-09',
      '2026-09-10',
      '2026-09-11',
      '2026-09-12',
      '2026-09-13',
    ]);
  });

  it('quando a data cai num domingo, a semana é a que termina nele', () => {
    // 2026-09-13 é domingo -> semana deve ser 07 a 13/09
    const { from, to } = weekRange('2026-09-13');
    expect(from).toBe('2026-09-07');
    expect(to).toBe('2026-09-13');
  });

  it('quando a data cai num sábado, a semana vai de segunda ao domingo seguinte', () => {
    // 2026-09-12 é sábado -> semana deve ser 07 a 13/09
    const { from, to } = weekRange('2026-09-12');
    expect(from).toBe('2026-09-07');
    expect(to).toBe('2026-09-13');
  });
});

describe('formatWeekdayLong', () => {
  it('nomeia o dia da semana em português', () => {
    expect(formatWeekdayLong('2026-09-10')).toBe('Quinta'); // quinta-feira
    expect(formatWeekdayLong('2026-09-13')).toBe('Domingo');
  });
});

describe('formatDatePtBr', () => {
  it('formata no padrão DD/MM/AAAA', () => {
    expect(formatDatePtBr('2026-09-10')).toBe('10/09/2026');
    expect(formatDatePtBr('2026-01-05')).toBe('05/01/2026');
  });
});
