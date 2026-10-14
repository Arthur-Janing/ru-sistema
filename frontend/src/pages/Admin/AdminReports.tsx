import { useEffect, useMemo, useState } from 'react';
import { Download, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDateTimePtBr, formatDatePtBr, todayISO } from '../../lib/dates';
import {
  addDays,
  ANSWER_LABELS,
  isNegativeAnswer,
  REPORT_TREATMENT_LABELS,
  REPORT_TREATMENT_OPTIONS,
} from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import type { EvaluationRow, Question, ReportTreatment, ReportTreatmentStatus } from '../../types';
import { EvaluationAttachments } from './EvaluationAttachments';
import { filtersQuery } from './filters';
import { TreatmentPanel } from './TreatmentPanel';

// Denúncias ficam em aberto por mais tempo do que o período padrão do
// painel (30 dias), então aqui o padrão é mais largo; o máximo da API é 366.
const DEFAULT_PERIOD_DAYS = 90;
const PAGE_SIZE = 30;

// "Em aberto" = recebida ou em apuração — o que ainda pede uma ação do admin.
type StatusFilter = 'abertas' | ReportTreatmentStatus | 'todas';

const OPEN_STATUSES: ReportTreatmentStatus[] = ['recebida', 'em_apuracao'];

function matchesStatus(row: EvaluationRow, filter: StatusFilter) {
  const status = row.treatment?.status ?? 'recebida';
  if (filter === 'todas') return true;
  if (filter === 'abertas') return OPEN_STATUSES.includes(status);
  return status === filter;
}

interface Props {
  questions: Question[];
}

// RF08 Comentários dos Usuários (canal Avaliar / Denunciar) — a parte do
// painel que cuida só das denúncias, separada do Histórico (que mistura
// avaliações, elogios/sugestões e denúncias). O usuário escolhe no fim da
// avaliação se o texto é "elogio, sugestão ou comentário" ou "denúncia"
// (comment_kind); só a denúncia nasce com tratamento (sql/014) e aparece
// aqui. Abre nas denúncias em aberto; o admin registra a situação e o que
// foi feito direto no card (PATCH /evaluations/:id/treatment).
export function AdminReports({ questions }: Props) {
  const [period, setPeriod] = useState(() => {
    const to = todayISO();
    return { from: addDays(to, -(DEFAULT_PERIOD_DAYS - 1)), to };
  });
  const [status, setStatus] = useState<StatusFilter>('abertas');
  const [loaded, setLoaded] = useState<{ query: string; rows: EvaluationRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);

  // sempre baixa todas as denúncias do período e filtra a situação aqui:
  // assim os contadores de cada situação saem da mesma resposta
  const query = filtersQuery({ ...period, commentKind: 'denuncia' });

  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationRow[]>(`/evaluations?${query}`)
      .then((rows) => {
        if (!cancelled) {
          setLoaded({ query, rows });
          setVisible(PAGE_SIZE);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Não foi possível carregar as denúncias'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const questionsById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const reasonLabels = useMemo(
    () => new Map(questions.flatMap((q) => q.reasons.map((r) => [r.id, r.label] as const))),
    [questions]
  );

  const all = loaded?.query === query ? loaded.rows : null;
  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = {
      abertas: 0,
      recebida: 0,
      em_apuracao: 0,
      resolvida: 0,
      todas: all?.length ?? 0,
    };
    for (const row of all ?? []) {
      const s = row.treatment?.status ?? 'recebida';
      result[s] += 1;
      if (OPEN_STATUSES.includes(s)) result.abertas += 1;
    }
    return result;
  }, [all]);
  const rows = all ? all.filter((row) => matchesStatus(row, status)) : null;

  function updateTreatment(id: string, treatment: ReportTreatment) {
    setLoaded((current) =>
      current
        ? { ...current, rows: current.rows.map((r) => (r.id === id ? { ...r, treatment } : r)) }
        : current
    );
  }

  function changeFrom(from: string) {
    setPeriod((p) => ({ from, to: p.to < from ? from : p.to }));
  }
  function changeTo(to: string) {
    setPeriod((p) => ({ to, from: p.from > to ? to : p.from }));
  }

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      await downloadAuthenticated(
        `/evaluations/export?${query}`,
        `denuncias-${period.from}-a-${period.to}.csv`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  const statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'abertas', label: 'Em aberto' },
    ...REPORT_TREATMENT_OPTIONS.map((o) => ({ value: o.value as StatusFilter, label: o.label })),
    { value: 'todas', label: 'Todas' },
  ];

  return (
    <div className="stack">
      <div className="filters-bar" role="group" aria-label="Filtros das denúncias">
        <div className="field">
          <label htmlFor="denuncias-de">De</label>
          <input
            id="denuncias-de"
            type="date"
            className="input"
            value={period.from}
            max={period.to}
            onChange={(e) => e.target.value && changeFrom(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="denuncias-ate">Até</label>
          <input
            id="denuncias-ate"
            type="date"
            className="input"
            value={period.to}
            min={period.from}
            onChange={(e) => e.target.value && changeTo(e.target.value)}
          />
        </div>
        <div className="field">
          <label id="denuncias-situacao-label">Situação</label>
          <div className="segmented" role="group" aria-labelledby="denuncias-situacao-label">
            {statusOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={status === o.value}
                onClick={() => setStatus(o.value)}
              >
                {o.label}
                {all && ` (${counts[o.value]})`}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="section-head">
        <div className="section-head__text">
          <h2>Denúncias</h2>
          <p className="muted">
            {rows
              ? `${rows.length} ${rows.length === 1 ? 'denúncia' : 'denúncias'} ${
                  status === 'abertas'
                    ? 'em aberto'
                    : status === 'todas'
                      ? 'no período'
                      : REPORT_TREATMENT_LABELS[status].toLowerCase()
                }`
              : 'Só o que foi enviado como denúncia, com a situação e o tratamento de cada uma.'}
          </p>
        </div>
        <button
          className="btn btn-sm btn-secondary"
          onClick={handleExport}
          disabled={exporting || !all || all.length === 0}
        >
          <Download size={16} /> {exporting ? 'Exportando…' : 'Exportar CSV'}
        </button>
      </div>

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {!rows && !error && (
        <div className="stack--tight" aria-busy="true">
          <div className="skeleton" style={{ height: 90 }} />
          <div className="skeleton" style={{ height: 90 }} />
        </div>
      )}

      {rows && rows.length === 0 && (
        <div className="empty-state panel">
          {status === 'abertas' ? <ShieldCheck size={28} /> : <ShieldAlert size={28} />}
          <strong>
            {status === 'abertas' ? 'Nenhuma denúncia em aberto' : 'Nenhuma denúncia'}
          </strong>
          <p>
            {status === 'abertas'
              ? 'Tudo o que chegou neste período já foi resolvido.'
              : 'Nenhuma denúncia com essa situação no período. Tente ampliar as datas.'}
          </p>
        </div>
      )}

      {rows && rows.length > 0 && (
        <ul className="evaluation-list">
          {rows.slice(0, visible).map((row) => {
            const treatment = row.treatment ?? {
              status: 'recebida' as const,
              note: null,
              updatedAt: null,
              updatedByName: null,
            };
            return (
              <li key={row.id} className="panel panel--flush evaluation-item panel--report">
                <div className="evaluation-item__head">
                  <div className="evaluation-item__title">
                    <strong>
                      <span className={`meal-tone--${row.meal}`}>
                        <MealIcon meal={row.meal} size={15} />
                      </span>
                      {MEAL_LABELS[row.meal]} de {formatDatePtBr(row.meal_date)}
                    </strong>
                    <span className={`badge badge-treatment--${treatment.status}`}>
                      {REPORT_TREATMENT_LABELS[treatment.status]}
                    </span>
                  </div>
                  <span className="evaluation-item__when">
                    enviada em {formatDateTimePtBr(row.created_at)}
                  </span>
                </div>
                <div className="evaluation-item__body">
                  {row.comment && (
                    <p className="evaluation-item__comment evaluation-item__comment--report">
                      “{row.comment}”
                    </p>
                  )}
                  <EvaluationAttachments attachments={row.attachments} />
                  {row.evaluation_answers.length > 0 && (
                    <details>
                      <summary>Respostas da avaliação ({row.evaluation_answers.length})</summary>
                      <dl className="evaluation-item__answers">
                        {row.evaluation_answers.map((answer) => {
                          const question = questionsById.get(answer.question_id);
                          const negative = question
                            ? isNegativeAnswer(question, answer.value)
                            : false;
                          return (
                            <div key={answer.question_id}>
                              <dt>{question?.dimension ?? 'Pergunta removida'}</dt>
                              <dd>
                                <span className={`badge ${negative ? 'badge-red' : 'badge-green'}`}>
                                  {ANSWER_LABELS[answer.value]}
                                </span>
                                {answer.evaluation_answer_reasons.length > 0 && (
                                  <span>
                                    {' '}
                                    {answer.evaluation_answer_reasons
                                      .map((r) => reasonLabels.get(r.reason_id) ?? '?')
                                      .join(' · ')}
                                  </span>
                                )}
                                {answer.detail && <em className="muted"> — “{answer.detail}”</em>}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    </details>
                  )}
                  <TreatmentPanel
                    evaluationId={row.id}
                    treatment={treatment}
                    onSaved={(t) => updateTreatment(row.id, t)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {rows && rows.length > visible && (
        <button type="button" className="btn" onClick={() => setVisible((n) => n + PAGE_SIZE)}>
          Mostrar mais ({rows.length - visible} restantes)
        </button>
      )}
    </div>
  );
}
