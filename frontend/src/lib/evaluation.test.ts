import { describe, expect, it } from 'vitest';
import {
  answerTone,
  countNegativeAnswers,
  formatResult,
  isNegativeAnswer,
  mealForHour,
  resultTone,
  scaleOf,
  suggestMeals,
} from './evaluation';
import { answered, ESCALA, SIM_NAO } from '../test-utils/answerTypes';

// Sugestão de refeição e regra de resposta negativa (tela Avaliar).

describe('mealForHour', () => {
  it('café até 10h, almoço até 16h, jantar depois', () => {
    expect(mealForHour(7)).toBe('cafe');
    expect(mealForHour(12)).toBe('almoco');
    expect(mealForHour(19)).toBe('jantar');
  });
});

describe('suggestMeals', () => {
  it('às 13h de uma quarta: hoje almoço, hoje café, ontem jantar, ontem almoço', () => {
    // 2026-09-30 é quarta-feira
    expect(suggestMeals('2026-09-30', 13, 3)).toEqual([
      { date: '2026-09-30', meal: 'almoco' },
      { date: '2026-09-30', meal: 'cafe' },
      { date: '2026-09-29', meal: 'jantar' },
      { date: '2026-09-29', meal: 'almoco' },
    ]);
  });

  it('na segunda de manhã sugere o domingo (o RU abre todos os dias)', () => {
    // 2026-09-28 é segunda-feira
    expect(suggestMeals('2026-09-28', 8, 3)).toEqual([
      { date: '2026-09-28', meal: 'cafe' },
      { date: '2026-09-27', meal: 'jantar' },
      { date: '2026-09-27', meal: 'almoco' },
      { date: '2026-09-27', meal: 'cafe' },
    ]);
  });

  it('respeita a janela retroativa', () => {
    expect(suggestMeals('2026-09-30', 8, 0)).toEqual([{ date: '2026-09-30', meal: 'cafe' }]);
  });
});

describe('isNegativeAnswer', () => {
  it('é a opção marcada como "indica problema" no tipo da pergunta', () => {
    const escala = { answer_type: ESCALA };
    expect(isNegativeAnswer(escala, 'ruim')).toBe(true);
    expect(isNegativeAnswer(escala, 'pessimo')).toBe(true);
    expect(isNegativeAnswer(escala, 'regular')).toBe(false);

    const simNao = { answer_type: SIM_NAO };
    expect(isNegativeAnswer(simNao, 'nao')).toBe(true);
    expect(isNegativeAnswer(simNao, 'sim')).toBe(false);
    expect(isNegativeAnswer(simNao, undefined)).toBe(false);
    // opção de outro tipo não conta
    expect(isNegativeAnswer(simNao, 'ruim')).toBe(false);
  });
});

// Leitura da média conforme a faixa do tipo (dashboard).
describe('formatResult / resultTone', () => {
  it('escala graduada: média "de N"; faixa 0–1: % sem problema', () => {
    const escala = scaleOf(ESCALA.options);
    expect(escala).toEqual({ min: 1, max: 5 });
    expect(formatResult(escala, 4.2)).toBe('4.20 de 5');
    expect(formatResult(escala, 4.2, true)).toBe('4.20');
    expect(formatResult(escala, null)).toBe('—');

    const simNao = scaleOf(SIM_NAO.options);
    expect(formatResult(simNao, 0.87)).toBe('87% sem problema');
    expect(formatResult(simNao, 0.87, true)).toBe('87%');
  });

  it('faixa bom/atenção/ruim pelo mesmo corte em qualquer escala', () => {
    const escala = scaleOf(ESCALA.options);
    expect(resultTone(escala, 4)).toBe('good');
    expect(resultTone(escala, 3)).toBe('warn');
    expect(resultTone(escala, 2.9)).toBe('bad');
    const simNao = scaleOf(SIM_NAO.options);
    expect(resultTone(simNao, 0.75)).toBe('good');
    expect(resultTone(simNao, 0.5)).toBe('warn');
    expect(resultTone(simNao, 0.2)).toBe('bad');
    expect(resultTone(simNao, null)).toBeNull();
  });
});

// Painel (RF10/RF16): cor da resposta e contagem de negativas por avaliação.
describe('answerTone', () => {
  it('escala: Ótimo/Bom positivo, Regular neutro, Ruim/Péssimo negativo', () => {
    const escala = scaleOf(ESCALA.options);
    expect(answerTone(answered('otimo'), escala)).toBe('positive');
    expect(answerTone(answered('bom'), escala)).toBe('positive');
    expect(answerTone(answered('regular'), escala)).toBe('neutral');
    expect(answerTone(answered('ruim'), escala)).toBe('negative');
    expect(answerTone(answered('pessimo'), escala)).toBe('negative');
  });

  it('Sim/Não: só positivo ou negativo; sem a faixa, idem', () => {
    const simNao = scaleOf(SIM_NAO.options);
    expect(answerTone(answered('nao'), simNao)).toBe('negative');
    expect(answerTone(answered('sim'), simNao)).toBe('positive');
    expect(answerTone(answered('regular'))).toBe('positive');
  });
});

describe('countNegativeAnswers', () => {
  it('conta pela opção embutida na resposta e ignora resposta sem opção', () => {
    expect(
      countNegativeAnswers([
        { option: answered('pessimo') },
        { option: answered('nao') },
        { option: answered('regular') },
        { option: null },
      ])
    ).toBe(2);
  });
});
