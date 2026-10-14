import { useEffect, useMemo, useState } from 'react';
import { Download, History, TriangleAlert } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDateTimePtBr, formatDatePtBr } from '../../lib/dates';
import { ANSWER_LABELS, isNegativeAnswer, REPORT_TREATMENT_LABELS } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import type { EvaluationFilters, EvaluationRow, Question, ReportTreatment } from '../../types';
import { EvaluationAttachments } from './EvaluationAttachments';
import { EvaluationFiltersBar } from './EvaluationFiltersBar';
import { filtersQuery } from './filters';
import { TreatmentPanel } from './TreatmentPanel';

// Quantas avaliações mostrar de uma vez; o CSV sempre leva o período todo.
const PAGE_SIZE = 50;

interface Props {
  filters: EvaluationFilters;
  onFiltersChange: (filters: EvaluationFilters) => void;
  questions: Question[];
}

// RF10 Relatórios / RF13 Exportação (CSV) / RF16 Histórico — cada avaliação
// com a refeição avaliada, quando foi respondida, as respostas, os motivos
// das negativas e os comentários. RF08 — nas denúncias, o admin registra a
// situação do tratamento e o que foi feito (também pela aba Denúncias,
// AdminReports, que mostra só elas).
export function AdminEvaluationsHistory({ filters, onFiltersChange, questions }: Props) {
  const [loaded, setLoaded] = useState<{ query: string; rows: EvaluationRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const query = filtersQuery(filters);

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
          setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o histórico');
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

  const rows = loaded?.query === query ? loaded.rows : null;

  function updateTreatment(id: string, treatment: ReportTreatment) {
    setLoaded((current) =>
      current
        ? { ...current, rows: current.rows.map((r) => (r.id === id ? { ...r, treatment } : r)) }
        : current
    );
  }

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      await downloadAuthenticated(
        `/evaluations/export?${query}`,
        `avaliacoes-${filters.from}-a-${filters.to}.csv`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="stack">
      <EvaluationFiltersBar filters={filters} onChange={onFiltersChange} questions={questions} />

      <div className="section-head">
        <div className="section-head__text">
          <h2>Histórico de avaliações</h2>
          <p className="muted">
            {rows
              ? `${rows.length} ${rows.length === 1 ? 'avaliação' : 'avaliações'} com esses filtros`
              : 'Cada resposta com a refeição avaliada, os motivos e os comentários.'}
          </p>
        </div>
        <button
          className="btn btn-sm btn-secondary"
          onClick={handleExport}
          disabled={exporting || !rows || rows.length === 0}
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
          <History size={28} />
          <strong>Nada por aqui</strong>
          <p>Nenhuma avaliação com esses filtros. Tente ampliar o período.</p>
        </div>
      )}

      {rows && rows.length > 0 && (
        <ul className="evaluation-list">
          {rows.slice(0, visible).map((row) => (
            <li
              key={row.id}
              className={`panel panel--flush evaluation-item${row.comment_kind === 'denuncia' ? ' panel--report' : ''}`}
            >
              <div className="evaluation-item__head">
                <div className="evaluation-item__title">
                  <strong>
                    <span className={`meal-tone--${row.meal}`}>
                      <MealIcon meal={row.meal} size={15} />
                    </span>
                    {MEAL_LABELS[row.meal]} de {formatDatePtBr(row.meal_date)}
                  </strong>
                  {row.comment_kind === 'denuncia' && (
                    <span className="badge badge--solid badge-red">Denúncia</span>
                  )}
                  {row.treatment && (
                    <span className={`badge badge-treatment--${row.treatment.status}`}>
                      {REPORT_TREATMENT_LABELS[row.treatment.status]}
                    </span>
                  )}
                </div>
                <span className="evaluation-item__when">
                  respondida em {formatDateTimePtBr(row.created_at)}
                </span>
              </div>
              <div className="evaluation-item__body">
                <dl className="evaluation-item__answers">
                  {row.evaluation_answers.map((answer) => {
                    const question = questionsById.get(answer.question_id);
                    const negative = question ? isNegativeAnswer(question, answer.value) : false;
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
                {row.comment && (
                  <p
                    className={`evaluation-item__comment${row.comment_kind === 'denuncia' ? ' evaluation-item__comment--report' : ''}`}
                  >
                    “{row.comment}”
                  </p>
                )}
                <EvaluationAttachments attachments={row.attachments} />
                {row.treatment && (
                  <TreatmentPanel
                    evaluationId={row.id}
                    treatment={row.treatment}
                    onSaved={(t) => updateTreatment(row.id, t)}
                  />
                )}
              </div>
            </li>
          ))}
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
