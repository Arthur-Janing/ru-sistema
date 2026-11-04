import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Printer, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, todayISO } from '../../lib/dates';
import { normalizedScore } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import { lastClosedMonth, monthLabel, monthOf, monthRange, shiftMonth } from '../../lib/monthly';
import type { DishReport, EvaluationReport, Scale, ThemeReport } from '../../types';

const DISHES = 3;
const REASONS = 5;
const THEMES = 5;
const CRITICAL = 3;
const MIN_DISH_ANSWERS = 3;

interface Loaded {
  month: string;
  current: EvaluationReport;
  previous: EvaluationReport;
  themes: ThemeReport | null;
}

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : String(Math.round(n));

function delta(now: number | null | undefined, before: number | null | undefined): string | null {
  if (now === null || now === undefined || before === null || before === undefined) return null;
  const d = Math.round(now) - Math.round(before);
  return d === 0 ? 'igual' : `${d > 0 ? '+' : '−'}${Math.abs(d)}`;
}

function dishScore(scale: Scale, d: DishReport) {
  return d.average === null ? null : Math.round(normalizedScore(scale, d.average) * 100);
}

// Frases do resumo, tiradas só dos números da página.
function highlights(l: Loaded): string[] {
  const { current: c, previous: p } = l;
  const lines: string[] = [];
  const index = c.index.score;
  const prevIndex = p.index.score;
  if (index !== null && prevIndex !== null) {
    const d = Math.round(index) - Math.round(prevIndex);
    lines.push(
      d === 0
        ? `O índice de satisfação ficou em ${fmt(index)}, igual ao mês anterior.`
        : `O índice de satisfação ${d > 0 ? 'subiu' : 'caiu'} de ${fmt(prevIndex)} para ${fmt(index)} (${d > 0 ? '+' : '−'}${Math.abs(d)}), com meta de ${c.index.target}.`
    );
  } else if (index !== null) {
    lines.push(`O índice de satisfação foi ${fmt(index)}, com meta de ${c.index.target}.`);
  }
  const worst = [...c.questions]
    .filter((q) => q.score !== null && q.answered > 0)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0];
  if (worst) {
    const reason = worst.reasons[0];
    lines.push(
      `A dimensão com pior resultado foi ${worst.dimension.toLowerCase()} (${fmt(worst.score)}${reason ? `; motivo mais citado: ${reason.label.toLowerCase()}` : ''}).`
    );
  }
  if (c.treatment.openOver7Days > 0) {
    lines.push(
      `${c.treatment.openOver7Days} ${c.treatment.openOver7Days === 1 ? 'denúncia do mês segue aberta' : 'denúncias do mês seguem abertas'} há mais de 7 dias.`
    );
  }
  const rest = c.production?.rest?.index;
  if (rest !== null && rest !== undefined) {
    const limit = c.production!.restLimit;
    lines.push(
      `O índice de resto-ingesta foi ${rest.toLocaleString('pt-BR')}% (${rest <= limit ? 'dentro' : 'acima'} da referência de ${limit}%).`
    );
  }
  return lines;
}

// RF10 Relatórios — o mês numa página para a CIAE: o que mudou contra o mês
// anterior, onde estão os problemas e o andamento das denúncias. Monta-se
// com os mesmos relatórios do Dashboard (agregados no banco), então os
// números batem com o painel. "Salvar em PDF" usa a impressão do navegador.
export function AdminMonthlyReport({
  initialMonth,
  onBack,
}: {
  initialMonth?: string;
  // aberto a partir do Dashboard: volta para ele
  onBack?: () => void;
}) {
  const today = todayISO();
  const [month, setMonth] = useState(initialMonth ?? lastClosedMonth(today));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ month: string; message: string } | null>(null);
  const loading = loaded?.month !== month && error?.month !== month;
  // mês em andamento: dá para ver, com aviso de parcial; o seguinte não existe
  const partial = month === monthOf(today);

  useEffect(() => {
    let stale = false;
    const range = monthRange(month);
    const before = monthRange(shiftMonth(month, -1));
    const q = (r: { from: string; to: string }) => `from=${r.from}&to=${r.to}`;
    Promise.all([
      api.get<EvaluationReport>(`/evaluations/report?${q(range)}`),
      api.get<EvaluationReport>(`/evaluations/report?${q(before)}`),
      // sem os temas o relatório ainda sai
      api.get<ThemeReport>(`/comment-themes/report?${q(range)}`).catch(() => null),
    ])
      .then(([current, previous, themes]) => {
        if (!stale) setLoaded({ month, current, previous, themes });
      })
      .catch((err) => {
        if (!stale) {
          setError({
            month,
            message: err instanceof ApiError ? err.message : 'Não foi possível montar o relatório.',
          });
        }
      });
    return () => {
      stale = true;
    };
  }, [month]);

  const data = loaded?.month === month ? loaded : null;

  return (
    <div className="stack monthly">
      <div className="row row--between row--wrap no-print">
        <div className="row row--wrap" style={{ gap: 'var(--space-1)' }}>
          {onBack && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onBack}
              style={{ marginRight: 'var(--space-2)' }}
            >
              <ArrowLeft size={16} /> Dashboard
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Mês anterior"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Próximo mês"
            disabled={partial}
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
          >
            <ChevronRight size={16} />
          </button>
          <strong style={{ marginLeft: 'var(--space-2)' }}>{monthLabel(month)}</strong>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          disabled={!data}
          onClick={() => window.print()}
        >
          <Printer size={16} /> Salvar em PDF
        </button>
      </div>

      {error?.month === month && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error.message}
        </p>
      )}
      {loading && <div className="skeleton" style={{ height: 320 }} aria-busy="true" />}
      {data && <MonthlyBody data={data} partial={partial} />}
    </div>
  );
}

function MonthlyBody({ data, partial }: { data: Loaded; partial: boolean }) {
  const { current: c, previous: p, themes } = data;
  const range = monthRange(data.month);
  const prevById = new Map(p.questions.map((q) => [q.id, q]));
  const dishQuestion = c.questions.find((q) => q.id === c.dishes.questionId);
  const scale = dishQuestion?.scale ?? { min: 1, max: 5 };
  const ranked = c.dishes.items
    .filter((d) => d.answered >= MIN_DISH_ANSWERS && d.average !== null)
    .sort((a, b) => (b.average ?? 0) - (a.average ?? 0));
  const best = ranked.slice(0, DISHES);
  const worst = ranked.slice(Math.max(DISHES, ranked.length - DISHES)).reverse();
  const reasons = c.questions
    .flatMap((q) => q.reasons.map((r) => ({ ...r, dimension: q.dimension })))
    .sort((a, b) => b.count - a.count)
    .slice(0, REASONS);
  const production = c.production;

  return (
    <article className="monthly__page stack" aria-labelledby="mensal-titulo">
      <header className="monthly__head">
        <span className="eyebrow eyebrow--blue">RU · UFSC Araranguá · CIAE</span>
        <h2 id="mensal-titulo">Relatório mensal — {monthLabel(data.month)}</h2>
        <p className="muted small">
          {formatDatePtBr(range.from)} a {formatDatePtBr(range.to)}, comparado com{' '}
          {monthLabel(shiftMonth(data.month, -1))}. Gerado em {new Date().toLocaleString('pt-BR')}.
          {partial && ' Mês em andamento: números parciais.'}
        </p>
      </header>

      {c.totalEvaluations === 0 ? (
        <p className="muted">Nenhuma avaliação neste mês.</p>
      ) : (
        <>
          <section className="stack--tight">
            <h3>Resumo</h3>
            <ul className="monthly__highlights">
              {highlights(data).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>

          <div className="stat-grid">
            <Kpi
              label="Índice de satisfação"
              value={fmt(c.index.score)}
              change={delta(c.index.score, p.index.score)}
              hint={`meta ${c.index.target}`}
            />
            <Kpi
              label="Avaliações"
              value={c.totalEvaluations.toLocaleString('pt-BR')}
              change={delta(c.totalEvaluations, p.totalEvaluations)}
              hint={`${c.withComment} com comentário`}
            />
            <Kpi
              label="Denúncias"
              value={String(c.reports)}
              change={null}
              hint={`${c.treatment.resolvida} resolvidas · ${c.reportsOpen} em aberto · ${c.treatment.openOver7Days} fora do prazo`}
            />
            {production?.participation?.rate !== undefined &&
              production.participation.rate !== null && (
                <Kpi
                  label="Taxa de participação"
                  value={`${production.participation.rate.toLocaleString('pt-BR')}%`}
                  change={null}
                  hint={`${production.participation.served.toLocaleString('pt-BR')} refeições servidas`}
                />
              )}
            {production?.rest?.index !== undefined && production.rest.index !== null && (
              <Kpi
                label="Resto-ingesta"
                value={`${production.rest.index.toLocaleString('pt-BR')}%`}
                change={null}
                hint={`referência: até ${production.restLimit}%`}
              />
            )}
          </div>

          <section className="stack--tight">
            <h3>Dimensões</h3>
            <div className="table-wrap">
              <table className="table table--stack">
                <thead>
                  <tr>
                    <th>Dimensão</th>
                    <th>{monthLabel(data.month)}</th>
                    <th>Mês anterior</th>
                    <th>Variação</th>
                    <th>Motivo mais citado</th>
                  </tr>
                </thead>
                <tbody>
                  {c.questions
                    .filter((q) => q.answered > 0)
                    .map((q) => {
                      const before = prevById.get(q.id)?.score ?? null;
                      return (
                        <tr key={q.id}>
                          <td data-label="Dimensão">{q.dimension}</td>
                          <td data-label={monthLabel(data.month)}>{fmt(q.score)}</td>
                          <td data-label="Mês anterior">{fmt(before)}</td>
                          <td data-label="Variação">{delta(q.score, before) ?? '—'}</td>
                          <td data-label="Motivo mais citado">
                            {q.reasons[0] ? `${q.reasons[0].label} (${q.reasons[0].count})` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>

          {ranked.length > 0 && (
            <section className="monthly__columns">
              <div className="stack--tight">
                <h3>Pratos mais bem avaliados</h3>
                <ol className="monthly__list">
                  {best.map((d) => (
                    <li key={d.mainDish}>
                      {d.mainDish} — {dishScore(scale, d)}{' '}
                      <span className="muted small">({d.answered} resp.)</span>
                    </li>
                  ))}
                </ol>
              </div>
              {ranked.length > DISHES && (
                <div className="stack--tight">
                  <h3>Pratos com pior avaliação</h3>
                  <ol className="monthly__list">
                    {worst.map((d) => (
                      <li key={d.mainDish}>
                        {d.mainDish} — {dishScore(scale, d)}{' '}
                        <span className="muted small">({d.answered} resp.)</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </section>
          )}

          <section className="monthly__columns">
            {reasons.length > 0 && (
              <div className="stack--tight">
                <h3>Principais problemas relatados</h3>
                <ol className="monthly__list">
                  {reasons.map((r) => (
                    <li key={`${r.dimension}-${r.id}`}>
                      {r.label}{' '}
                      <span className="muted small">
                        ({r.dimension}, {r.count})
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {themes && themes.themes.length > 0 && (
              <div className="stack--tight">
                <h3>Temas dos comentários</h3>
                <ol className="monthly__list">
                  {themes.themes.slice(0, THEMES).map((t) => (
                    <li key={t.id}>
                      {t.label}{' '}
                      <span className="muted small">
                        ({t.count}; mês anterior {t.previous})
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>

          {c.criticalMeals.length > 0 && (
            <section className="stack--tight">
              <h3>Refeições críticas</h3>
              <ul className="monthly__list">
                {c.criticalMeals.slice(0, CRITICAL).map((m) => (
                  <li key={`${m.date}-${m.meal}`}>
                    {MEAL_LABELS[m.meal]} de {formatDatePtBr(m.date)}
                    {m.mainDish && ` (${m.mainDish})`} — índice {fmt(m.index)}
                    {m.topReason && `; ${m.topReason.label.toLowerCase()}`}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <p className="muted text-xs">
        Protótipo acadêmico (DEC0013, UFSC Araranguá), não é um canal oficial da UFSC. Índice de 0 a
        100: média, por avaliação, das respostas convertidas para a mesma escala.
      </p>
    </article>
  );
}

function Kpi({
  label,
  value,
  change,
  hint,
}: {
  label: string;
  value: string;
  change: string | null;
  hint: string;
}) {
  return (
    <div className="stat-card">
      <span className="stat-card__label">{label}</span>
      <span className="stat-card__value">
        {value}
        {change && <span className="monthly__delta"> {change}</span>}
      </span>
      <span className="stat-card__hint">{hint}</span>
    </div>
  );
}
