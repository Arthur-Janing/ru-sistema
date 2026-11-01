import { useState, type FormEvent } from 'react';
import { CircleCheck, CircleDot, Search, TriangleAlert, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import { REPORT_TREATMENT_LABELS } from '../../lib/evaluation';
import { forgetCode, loadSavedCodes } from '../../lib/trackingCodes';
import type { TrackedReport } from '../../types';

// RF08/RF14 — quem denunciou acompanha a denúncia pelo código recebido no
// envio, sem login e sem se identificar. Mostra a situação, as datas das
// mudanças e a resposta da equipe; nada do que é interno do painel.
export function ReportTracker({ initialCode }: { initialCode?: string }) {
  const [code, setCode] = useState(initialCode ?? '');
  const [saved, setSaved] = useState<string[]>(loadSavedCodes);
  const [result, setResult] = useState<{ code: string; report: TrackedReport } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function lookup(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const report = await api.get<TrackedReport>(
        `/evaluations/track/${encodeURIComponent(trimmed)}`,
        { auth: false }
      );
      setResult({ code: trimmed, report });
    } catch (err) {
      setResult(null);
      setError(err instanceof ApiError ? err.message : 'Não foi possível consultar agora.');
    } finally {
      setLoading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void lookup(code);
  }

  return (
    <section className="panel stack" aria-labelledby="acompanhar-titulo">
      <div className="panel-head">
        <h2 id="acompanhar-titulo">Acompanhar uma denúncia</h2>
      </div>
      <p className="muted">
        Use o código que apareceu quando você enviou a denúncia. Ninguém sabe quem consultou.
      </p>

      <form className="row row--wrap tracker__form" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="codigo-denuncia">
          Código da denúncia
        </label>
        <input
          id="codigo-denuncia"
          className="input tracker__input"
          placeholder="XXXX-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={loading || !code.trim()}>
          <Search size={16} /> {loading ? 'Consultando…' : 'Consultar'}
        </button>
      </form>

      {saved.length > 0 && (
        <div className="stack--tight">
          <span className="muted small">Denúncias feitas neste aparelho:</span>
          <ul className="list-plain tracker__saved">
            {saved.map((c) => (
              <li key={c} className="row row--between">
                <button
                  type="button"
                  className="link-button tracker__code"
                  onClick={() => {
                    setCode(c);
                    void lookup(c);
                  }}
                >
                  {c}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  aria-label={`Remover ${c} deste aparelho`}
                  onClick={() => setSaved(forgetCode(c))}
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {result && <TrackedReportView report={result.report} />}
    </section>
  );
}

const STEPS = ['recebida', 'em_apuracao', 'resolvida'] as const;

function TrackedReportView({ report }: { report: TrackedReport }) {
  const current = STEPS.indexOf(report.status);
  const dateOf = (status: (typeof STEPS)[number]) =>
    status === 'recebida'
      ? report.receivedOn
      : ([...report.updates].reverse().find((u) => u.status === status)?.on ?? null);

  return (
    <div className="tracker__result stack" aria-live="polite">
      <div className="row row--wrap row--between">
        <strong>{report.protocol ?? 'Denúncia'}</strong>
        <span className={report.status === 'resolvida' ? 'badge badge-green' : 'badge'}>
          {REPORT_TREATMENT_LABELS[report.status]}
        </span>
      </div>
      {report.category && <p className="muted small">Assunto: {report.category}</p>}

      <ol className="tracker__steps">
        {STEPS.map((step, i) => {
          const reached = i <= current;
          const on = reached ? dateOf(step) : null;
          return (
            <li key={step} className={reached ? 'is-reached' : undefined}>
              {reached ? (
                <CircleCheck size={18} aria-hidden="true" />
              ) : (
                <CircleDot size={18} aria-hidden="true" />
              )}
              <span>
                {REPORT_TREATMENT_LABELS[step]}
                {on && <span className="muted small"> · {formatDatePtBr(on)}</span>}
              </span>
            </li>
          );
        })}
      </ol>

      {report.response ? (
        <blockquote className="tracker__response">
          <span className="eyebrow">Resposta da equipe</span>
          <p>{report.response.text}</p>
          {report.response.on && (
            <span className="muted small">{formatDatePtBr(report.response.on)}</span>
          )}
        </blockquote>
      ) : (
        <p className="muted small">
          {report.status === 'resolvida'
            ? 'A denúncia foi resolvida.'
            : 'Ainda sem resposta da equipe. Volte a consultar em alguns dias.'}
        </p>
      )}
    </div>
  );
}
