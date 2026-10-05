import { useEffect, useMemo, useState } from 'react';
import { Download, History, TriangleAlert } from 'lucide-react';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import { ANSWER_LABELS, isNegativeAnswer } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import type { EvaluationFilters, EvaluationRow, Question } from '../../types';
import { EvaluationFiltersBar } from './EvaluationFiltersBar';
import { filtersQuery } from './filters';

// Quantas avaliações mostrar de uma vez; o CSV sempre leva o período todo.
const PAGE_SIZE = 50;

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface Props {
  filters: EvaluationFilters;
  onFiltersChange: (filters: EvaluationFilters) => void;
  questions: Question[];
}

// RF10 Relatórios / RF13 Exportação (CSV) / RF16 Histórico — cada avaliação
// com a refeição avaliada, quando foi respondida, as respostas, os motivos
// das negativas e os comentários.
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

      <div className="row row--between row--wrap">
        <h2 style={{ fontSize: '1rem' }}>
          Histórico de avaliações
          {rows && <span className="muted"> · {rows.length}</span>}
        </h2>
        <button
          className="btn btn-sm"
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
          <p>Nenhuma avaliação com esses filtros.</p>
        </div>
      )}

      {rows && rows.length > 0 && (
        <ul className="evaluation-list">
          {rows.slice(0, visible).map((row) => (
            <li
              key={row.id}
              className={`panel evaluation-item${row.comment_kind === 'denuncia' ? ' panel--report' : ''}`}
            >
              <div className="row row--between row--wrap">
                <strong>
                  {row.comment_kind === 'denuncia' && (
                    <span className="badge badge-red" style={{ marginRight: '0.5rem' }}>
                      Denúncia
                    </span>
                  )}
                  {MEAL_LABELS[row.meal]} de {formatDatePtBr(row.meal_date)}
                </strong>
                <span className="muted" style={{ fontSize: '0.8rem' }}>
                  respondida em {formatDateTime(row.created_at)}
                </span>
              </div>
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
              {row.attachments.length > 0 && (
                <ul className="evaluation-item__photos" aria-label="Imagens anexadas">
                  {row.attachments.map((attachment, index) =>
                    attachment.url ? (
                      <li key={attachment.id}>
                        <a
                          href={attachment.url}
                          target="_blank"
                          rel="noreferrer"
                          className="evaluation-item__photo-view"
                        >
                          <img
                            src={attachment.url}
                            alt={`Imagem ${index + 1} anexada — abrir em tamanho real`}
                            loading="lazy"
                          />
                        </a>
                        {attachment.downloadUrl && (
                          <a
                            href={attachment.downloadUrl}
                            download
                            className="evaluation-item__photo-download"
                            aria-label={`Baixar imagem ${index + 1}`}
                          >
                            <Download size={14} /> Baixar
                          </a>
                        )}
                      </li>
                    ) : (
                      <li key={attachment.id} className="muted">
                        Imagem {index + 1} indisponível
                      </li>
                    )
                  )}
                </ul>
              )}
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
