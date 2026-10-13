import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ClipboardCheck, Download, History, TriangleAlert } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDatePtBr } from '../../lib/dates';
import {
  ANSWER_LABELS,
  isNegativeAnswer,
  REPORT_TREATMENT_LABELS,
  REPORT_TREATMENT_OPTIONS,
} from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import type {
  EvaluationFilters,
  EvaluationRow,
  Question,
  ReportTreatment,
  ReportTreatmentStatus,
} from '../../types';
import { EvaluationFiltersBar } from './EvaluationFiltersBar';
import { filtersQuery } from './filters';

// Quantas avaliações mostrar de uma vez; o CSV sempre leva o período todo.
const PAGE_SIZE = 50;
const MAX_TREATMENT_NOTE = 1000;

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
// das negativas e os comentários. RF08 — nas denúncias, o admin registra a
// situação do tratamento e o que foi feito.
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
                  respondida em {formatDateTime(row.created_at)}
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

// RF08 — resposta à denúncia: o admin escolhe a situação (recebida → em
// apuração → resolvida) e anota o que foi feito. Fica visível para os outros
// admins, com quem e quando registrou. PATCH /evaluations/:id/treatment.
function TreatmentPanel({
  evaluationId,
  treatment,
  onSaved,
}: {
  evaluationId: string;
  treatment: ReportTreatment;
  onSaved: (treatment: ReportTreatment) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<ReportTreatmentStatus>(treatment.status);
  const [note, setNote] = useState(treatment.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEditing() {
    setStatus(treatment.status);
    setNote(treatment.note ?? '');
    setError(null);
    setEditing(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await api.patch<ReportTreatment>(`/evaluations/${evaluationId}/treatment`, {
        status,
        note: note.trim() || null,
      });
      onSaved(saved);
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar o tratamento.');
    } finally {
      setSaving(false);
    }
  }

  const updatedInfo =
    treatment.updatedAt &&
    `${treatment.updatedByName ?? 'admin'} em ${formatDateTime(treatment.updatedAt)}`;

  if (!editing) {
    return (
      <div className="treatment">
        <div className="treatment__head">
          <span className="treatment__title row" style={{ gap: '0.35rem' }}>
            <ClipboardCheck size={15} /> Tratamento da denúncia
          </span>
          <button type="button" className="btn btn-sm" onClick={startEditing}>
            {treatment.updatedAt ? 'Atualizar tratamento' : 'Registrar tratamento'}
          </button>
        </div>
        {treatment.note ? (
          <p className="treatment__note">{treatment.note}</p>
        ) : (
          <p className="muted">
            {treatment.status === 'recebida' ? 'Ainda sem tratamento registrado.' : 'Sem anotação.'}
          </p>
        )}
        {updatedInfo && (
          <p className="muted small">
            {REPORT_TREATMENT_LABELS[treatment.status]} · registrado por {updatedInfo}
          </p>
        )}
      </div>
    );
  }

  const statusLabelId = `treatment-status-${evaluationId}`;
  const noteId = `treatment-note-${evaluationId}`;

  return (
    <form className="treatment" onSubmit={handleSubmit}>
      <span className="treatment__title row" style={{ gap: '0.35rem' }}>
        <ClipboardCheck size={15} /> Tratamento da denúncia
      </span>
      <div className="field">
        <label id={statusLabelId}>Situação</label>
        <div className="segmented" role="group" aria-labelledby={statusLabelId}>
          {REPORT_TREATMENT_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={status === o.value}
              onClick={() => setStatus(o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor={noteId}>O que foi feito</label>
        <textarea
          id={noteId}
          className="input"
          rows={3}
          maxLength={MAX_TREATMENT_NOTE}
          placeholder="Ex.: equipe orientada, limpeza reforçada no dia seguinte."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <span className="field__hint">
          {note.length}/{MAX_TREATMENT_NOTE}
        </span>
      </div>
      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      <div className="row row--wrap">
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar tratamento'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setEditing(false)}
          disabled={saving}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
