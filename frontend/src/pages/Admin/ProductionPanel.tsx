import { Scale as ScaleIcon } from 'lucide-react';
import { normalizedScore } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import type { ProductionReport, Scale } from '../../types';

const DISHES_SHOWN = 8;

type Tone = 'good' | 'warn' | 'bad';

// Até a referência é aceitável; até 1,5× a referência, atenção.
function restTone(index: number | null, limit: number): Tone | null {
  if (index === null) return null;
  if (index <= limit) return 'good';
  if (index <= limit * 1.5) return 'warn';
  return 'bad';
}

const pct = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('pt-BR')}%`);
const grams = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('pt-BR')} g`);

interface Props {
  production: ProductionReport | null;
  // escala da pergunta do ranking de pratos (para a nota de 0 a 100)
  dishScale: Scale;
  target: number;
}

// RF09/RF11 — o que a gestão de restaurante mede além da avaliação: a taxa
// de participação real (avaliações ÷ refeições servidas) e o índice de
// resto-ingesta (resto ÷ distribuído), por refeição e por prato, cruzado
// com a nota. "Prato com nota baixa e muito resto" é o que muda o cardápio.
export function ProductionPanel({ production, dishScale, target }: Props) {
  if (!production) {
    return (
      <section className="panel stack" aria-labelledby="producao-titulo">
        <div className="panel-head">
          <h2 id="producao-titulo">Produção e resto-ingesta</h2>
        </div>
        <p className="muted">
          Registre as refeições servidas e o peso do resto em{' '}
          <strong>Cardápio → Produção e resto</strong> para ver aqui a taxa de participação real e o
          índice de resto-ingesta de cada prato.
        </p>
      </section>
    );
  }

  const { participation, rest, surplus, restLimit } = production;
  const tone = restTone(rest?.index ?? null, restLimit);
  const dishes = production.dishes.slice(0, DISHES_SHOWN);

  return (
    <section className="panel stack" aria-labelledby="producao-titulo">
      <div className="panel-head">
        <h2 id="producao-titulo">Produção e resto-ingesta</h2>
        <span className="muted small">
          {production.slots}{' '}
          {production.slots === 1 ? 'refeição registrada' : 'refeições registradas'}
        </span>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-card__label">Refeições servidas</span>
          <span className="stat-card__value">{production.served.toLocaleString('pt-BR')}</span>
          <span className="stat-card__hint">nas refeições com o número registrado</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Taxa de participação</span>
          <span className="stat-card__value">{pct(participation?.rate ?? null)}</span>
          <span className="stat-card__hint">
            {participation
              ? `${participation.evaluations.toLocaleString('pt-BR')} avaliações em ${participation.served.toLocaleString('pt-BR')} refeições servidas`
              : 'registre as refeições servidas'}
          </span>
        </div>
        <div className={`stat-card${tone ? ` stat-card--target-${tone}` : ''}`}>
          <span className="stat-card__label">Resto-ingesta</span>
          <span className="stat-card__value">{pct(rest?.index ?? null)}</span>
          <span className="stat-card__hint">
            {rest
              ? `${rest.leftoverKg.toLocaleString('pt-BR')} kg de ${rest.distributedKg.toLocaleString('pt-BR')} kg distribuídos · referência: até ${restLimit}%`
              : 'registre o peso distribuído e o do resto'}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Resto por pessoa</span>
          <span className="stat-card__value">{grams(rest?.perCapitaG ?? null)}</span>
          <span className="stat-card__hint">
            {surplus
              ? `sobra limpa: ${surplus.kg.toLocaleString('pt-BR')} kg${surplus.perCapitaG !== null ? ` (${grams(surplus.perCapitaG)} por pessoa)` : ''}`
              : 'o que voltou no prato, por refeição servida'}
          </span>
        </div>
      </div>

      {production.byMeal.length > 1 && (
        <ul className="list-plain production-meals">
          {production.byMeal.map((m) => (
            <li key={m.meal} className="row row--between row--wrap">
              <strong>{MEAL_LABELS[m.meal]}</strong>
              <span className="muted small">
                {m.served.toLocaleString('pt-BR')} servidas · participação{' '}
                {pct(m.participationRate)} · resto {pct(m.restIndex)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {dishes.length > 0 && (
        <div className="table-wrap">
          <table className="table table--stack">
            <caption className="table__caption">
              <ScaleIcon size={16} aria-hidden="true" /> Pratos: resto × nota (maior resto primeiro)
            </caption>
            <thead>
              <tr>
                <th>Prato</th>
                <th>Resto-ingesta</th>
                <th>Resto por pessoa</th>
                <th>Nota (0–100)</th>
              </tr>
            </thead>
            <tbody>
              {dishes.map((d) => {
                const score =
                  d.average === null
                    ? null
                    : Math.round(normalizedScore(dishScale, d.average) * 100);
                // o que mais pede revisão do cardápio
                const alert =
                  d.restIndex !== null &&
                  d.restIndex > restLimit &&
                  score !== null &&
                  score < target;
                return (
                  <tr key={d.mainDish} className={alert ? 'production-dish--alert' : undefined}>
                    <td data-label="Prato">
                      <strong>{d.mainDish}</strong>
                      <span className="muted small">
                        {' '}
                        · {d.slots} {d.slots === 1 ? 'vez' : 'vezes'}
                      </span>
                      {alert && <span className="badge badge-red">nota baixa e muito resto</span>}
                    </td>
                    <td data-label="Resto-ingesta">{pct(d.restIndex)}</td>
                    <td data-label="Resto por pessoa">{grams(d.leftoverPerCapitaG)}</td>
                    <td data-label="Nota (0–100)">
                      {score === null ? (
                        <span className="muted">sem avaliação</span>
                      ) : (
                        <>
                          {score}
                          <span className="muted small"> · {d.answered} resp.</span>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
