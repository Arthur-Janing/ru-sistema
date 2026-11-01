import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, MessageSquareText } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { EvaluationFilters, ThemeReport } from '../../types';

// Só o período e a refeição: os temas olham para todos os comentários do
// recorte, não para um indicador ou motivo.
function themeQuery(filters: EvaluationFilters) {
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.meal) params.set('meal', filters.meal);
  return params.toString();
}

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

// RF08/RF09 — o que mais apareceu nos comentários do período, por regras
// locais (palavras-chave editáveis na aba Perguntas; nenhum texto sai do
// sistema), com a variação contra o período anterior. O "com problema" vem
// da própria avaliação (resposta negativa ou denúncia), não de adivinhar o
// tom pelo texto.
export function CommentThemesPanel({ filters }: { filters: EvaluationFilters }) {
  const query = themeQuery(filters);
  const [result, setResult] = useState<{
    query: string;
    report: ThemeReport | null;
    error: string | null;
  } | null>(null);
  const loading = result?.query !== query;

  useEffect(() => {
    let stale = false;
    api
      .get<ThemeReport>(`/comment-themes/report?${query}`)
      .then((report) => !stale && setResult({ query, report, error: null }))
      .catch(
        (err) =>
          !stale &&
          setResult({
            query,
            report: null,
            error:
              err instanceof ApiError ? err.message : 'Não foi possível analisar os comentários.',
          })
      );
    return () => {
      stale = true;
    };
  }, [query]);

  const report = loading ? null : result.report;
  const max = Math.max(1, ...(report?.themes.map((t) => t.count) ?? []));

  return (
    <section className="panel stack" aria-labelledby="temas-titulo">
      <div className="panel-head">
        <h2 id="temas-titulo">
          <MessageSquareText size={18} aria-hidden="true" /> Temas dos comentários
        </h2>
        {report && report.comments > 0 && (
          <span className="muted small">
            {report.comments} comentários · {pct(report.classified, report.comments)}% com tema ·{' '}
            {pct(report.withProblem, report.comments)}% de avaliações com algum problema
          </span>
        )}
      </div>

      {loading && <div className="skeleton" style={{ height: 120 }} aria-busy="true" />}
      {!loading && result.error && <p className="muted">{result.error}</p>}
      {report && report.comments === 0 && <p className="muted">Nenhum comentário no período.</p>}
      {report && report.comments > 0 && report.themes.length === 0 && (
        <p className="muted">
          Nenhum comentário caiu num tema. Ajuste as palavras-chave em Perguntas → Temas dos
          comentários.
        </p>
      )}
      {report?.truncated && (
        <p className="muted small">
          Período com muitos comentários: a análise usou os 5.000 mais recentes.
        </p>
      )}

      {report && report.themes.length > 0 && (
        <ul className="list-plain themes">
          {report.themes.map((t) => {
            const delta = t.count - t.previous;
            return (
              <li key={t.id} className="stack--tight">
                <div className="row row--between row--wrap">
                  <strong>{t.label}</strong>
                  <span className="themes__count">
                    {t.count}
                    {delta !== 0 && (
                      <span
                        className={`themes__delta ${delta > 0 ? 'themes__delta--up' : 'themes__delta--down'}`}
                        title={`no período anterior: ${t.previous}`}
                      >
                        {delta > 0 ? (
                          <ArrowUp size={14} aria-hidden="true" />
                        ) : (
                          <ArrowDown size={14} aria-hidden="true" />
                        )}
                        {Math.abs(delta)}
                        <span className="visually-hidden">
                          {delta > 0 ? ' a mais' : ' a menos'} que no período anterior
                        </span>
                      </span>
                    )}
                  </span>
                </div>
                <span className="themes__bar" aria-hidden="true">
                  <span style={{ width: `${(t.count / max) * 100}%` }} />
                </span>
                <span className="muted small">
                  {pct(t.withProblem, t.count)}% vieram de avaliações com algum problema
                </span>
                {t.examples.length > 0 && (
                  <details className="themes__examples">
                    <summary>Exemplos</summary>
                    <ul>
                      {t.examples.map((e, i) => (
                        <li key={i}>“{e}”</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
