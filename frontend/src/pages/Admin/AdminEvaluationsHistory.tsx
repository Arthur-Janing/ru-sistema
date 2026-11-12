import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  History,
  MessageSquare,
  ThumbsUp,
  TriangleAlert,
} from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { formatDateTimePtBr, formatDatePtBr } from '../../lib/dates';
import { countNegativeAnswers, REPORT_TREATMENT_LABELS } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import type {
  EvaluationFilters,
  EvaluationListResponse,
  EvaluationRow,
  Question,
  ReportTreatment,
} from '../../types';
import { EvaluationAttachments } from './EvaluationAttachments';
import { EvaluationAnswers, EvaluationComment } from './EvaluationDetails';
import { EvaluationFiltersBar } from './EvaluationFiltersBar';
import { filtersQuery } from './filters';
import { TreatmentPanel } from './TreatmentPanel';
import { TruncatedNotice } from './TruncatedNotice';

// Quantas avaliações mostrar de uma vez; o CSV sempre leva o período todo.
const PAGE_SIZE = 50;

// Recorte rápido sobre o que a API já mandou: tudo, ou só o que teve
// alguma resposta negativa (o que o admin quer olhar primeiro).
type Scope = 'todas' | 'negativas';

interface Props {
  filters: EvaluationFilters;
  onFiltersChange: (filters: EvaluationFilters) => void;
  questions: Question[];
  // tratar denúncia (PATCH /evaluations/:id/treatment) exige a aba Denúncias;
  // a nutricionista pode ter o Histórico sem ela (RF12)
  canTreat?: boolean;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

// RF10 Relatórios / RF13 Exportação (CSV) / RF16 Histórico — cada avaliação
// com a refeição avaliada, quando foi respondida, as respostas, os motivos
// das negativas e os comentários. RF08 — nas denúncias, o admin registra a
// situação do tratamento e o que foi feito (também pela aba Denúncias,
// AdminReports, que mostra só elas).
export function AdminEvaluationsHistory({
  filters,
  onFiltersChange,
  questions,
  canTreat = true,
}: Props) {
  const [loaded, setLoaded] = useState<{
    query: string;
    rows: EvaluationRow[];
    truncated: boolean;
  } | null>(null);
  const [csvTruncated, setCsvTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [scope, setScope] = useState<Scope>('todas');
  // a lista abre recolhida (só o cabeçalho de cada avaliação, com os
  // selos); a seta de cada item mostra respostas, comentário e fotos
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const query = filtersQuery(filters);

  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationListResponse>(`/evaluations?${query}`)
      .then(({ items, truncated }) => {
        if (!cancelled) {
          setLoaded({ query, rows: items, truncated });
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

  // Resumo do que veio e recorte "só com negativas" — calculados aqui, a
  // partir da mesma resposta da API (o CSV continua levando o período todo).
  const summary = useMemo(() => {
    if (!rows) return null;
    const negatives = new Map(
      rows.map((r) => [r.id, countNegativeAnswers(r.evaluation_answers)] as const)
    );
    return {
      negatives,
      withNegatives: rows.filter((r) => (negatives.get(r.id) ?? 0) > 0),
      reports: rows.filter((r) => r.comment_kind === 'denuncia').length,
      comments: rows.filter((r) => r.comment !== null && r.comment_kind !== 'denuncia').length,
      withPhotos: rows.filter((r) => r.attachments.length > 0).length,
    };
  }, [rows]);

  const shown = rows && summary ? (scope === 'negativas' ? summary.withNegatives : rows) : null;

  const summaryText = (() => {
    if (!rows || !summary) {
      return 'Cada resposta com a refeição avaliada, os motivos e os comentários.';
    }
    const parts = [`${plural(rows.length, 'avaliação', 'avaliações')} com esses filtros`];
    if (summary.withNegatives.length > 0) {
      parts.push(`${summary.withNegatives.length} com respostas negativas`);
    }
    if (summary.reports > 0) parts.push(plural(summary.reports, 'denúncia', 'denúncias'));
    if (summary.comments > 0) parts.push(`${summary.comments} com comentário`);
    if (summary.withPhotos > 0) parts.push(`${summary.withPhotos} com foto`);
    return parts.join(' · ');
  })();

  function changeScope(next: Scope) {
    setScope(next);
    setVisible(PAGE_SIZE);
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const visibleRows = shown ? shown.slice(0, visible) : [];
  const allExpanded = visibleRows.length > 0 && visibleRows.every((r) => expanded.has(r.id));

  function toggleAll() {
    setExpanded(allExpanded ? new Set() : new Set(visibleRows.map((r) => r.id)));
  }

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
    setCsvTruncated(false);
    try {
      const { truncated } = await downloadAuthenticated(
        `/evaluations/export?${query}`,
        `avaliacoes-${filters.from}-a-${filters.to}.csv`
      );
      setCsvTruncated(truncated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="stack">
      <EvaluationFiltersBar
        filters={filters}
        onChange={onFiltersChange}
        questions={questions}
        showPresets
      />

      <div className="section-head">
        <div className="section-head__text">
          <h2>Histórico de avaliações</h2>
          <p className="muted">{summaryText}</p>
        </div>
        <div className="row row--wrap">
          <div
            className="segmented segmented--compact"
            role="group"
            aria-label="Quais avaliações mostrar"
          >
            <button
              type="button"
              aria-pressed={scope === 'todas'}
              onClick={() => changeScope('todas')}
            >
              Todas{rows && ` (${rows.length})`}
            </button>
            <button
              type="button"
              aria-pressed={scope === 'negativas'}
              onClick={() => changeScope('negativas')}
            >
              Com negativas{summary && ` (${summary.withNegatives.length})`}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleAll}
            disabled={visibleRows.length === 0}
          >
            {allExpanded ? <ChevronsDownUp size={16} /> : <ChevronsUpDown size={16} />}
            {allExpanded ? 'Recolher todas' : 'Expandir todas'}
          </button>
          <button
            className="btn btn-sm btn-secondary"
            onClick={handleExport}
            disabled={exporting || !rows || rows.length === 0}
          >
            <Download size={16} /> {exporting ? 'Exportando…' : 'Exportar CSV'}
          </button>
        </div>
      </div>

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      {rows && loaded?.truncated && <TruncatedNotice what="lista" />}
      {csvTruncated && <TruncatedNotice what="csv" />}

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

      {rows && rows.length > 0 && shown && shown.length === 0 && (
        <div className="empty-state panel">
          <ThumbsUp size={28} />
          <strong>Nenhuma resposta negativa</strong>
          <p>Nenhuma das avaliações com esses filtros teve resposta Ruim, Péssimo ou negativa.</p>
        </div>
      )}

      {shown && shown.length > 0 && (
        <ul className="evaluation-list">
          {visibleRows.map((row) => {
            const negatives = summary?.negatives.get(row.id) ?? 0;
            // só diz "nenhuma negativa" se as perguntas já estão carregadas
            const answersKnown = row.evaluation_answers.some((a) =>
              questionsById.has(a.question_id)
            );
            const photos = row.attachments.length;
            const open = expanded.has(row.id);
            const what = `${MEAL_LABELS[row.meal]} de ${formatDatePtBr(row.meal_date)}`;
            return (
              <li
                key={row.id}
                className={`panel panel--flush evaluation-item${row.comment_kind === 'denuncia' ? ' panel--report' : ''}`}
              >
                <div
                  className={`evaluation-item__head${open ? '' : ' evaluation-item__head--collapsed'}`}
                >
                  <div className="evaluation-item__title">
                    <strong>
                      <span className={`meal-tone--${row.meal}`}>
                        <MealIcon meal={row.meal} size={15} />
                      </span>
                      {MEAL_LABELS[row.meal]} de {formatDatePtBr(row.meal_date)}
                    </strong>
                    {answersKnown &&
                      (negatives > 0 ? (
                        <span className="badge badge-red">
                          {plural(negatives, 'negativa', 'negativas')}
                        </span>
                      ) : (
                        <span className="badge badge-green">Nenhuma negativa</span>
                      ))}
                    {row.comment_kind === 'denuncia' && (
                      <span className="badge badge--solid badge-red">Denúncia</span>
                    )}
                    {row.treatment && (
                      <span className={`badge badge-treatment--${row.treatment.status}`}>
                        {REPORT_TREATMENT_LABELS[row.treatment.status]}
                      </span>
                    )}
                    {row.comment && row.comment_kind !== 'denuncia' && (
                      <span className="badge">
                        <MessageSquare size={12} /> Comentário
                      </span>
                    )}
                    {photos > 0 && (
                      <span className="badge">
                        <Camera size={12} /> {plural(photos, 'foto', 'fotos')}
                      </span>
                    )}
                  </div>
                  <div className="evaluation-item__aside">
                    <span className="evaluation-item__when">
                      respondida em {formatDateTimePtBr(row.created_at)}
                    </span>
                    <button
                      type="button"
                      className="evaluation-item__toggle"
                      aria-expanded={open}
                      aria-controls={`avaliacao-${row.id}`}
                      aria-label={`${open ? 'Recolher' : 'Mostrar'} detalhes — ${what}`}
                      title={open ? 'Recolher detalhes' : 'Mostrar detalhes'}
                      onClick={() => toggleExpanded(row.id)}
                    >
                      <ChevronDown size={20} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {open && (
                  <div className="evaluation-item__body" id={`avaliacao-${row.id}`}>
                    <EvaluationAnswers
                      answers={row.evaluation_answers}
                      questionsById={questionsById}
                      reasonLabels={reasonLabels}
                    />
                    {row.comment && (
                      <EvaluationComment comment={row.comment} kind={row.comment_kind} />
                    )}
                    <EvaluationAttachments attachments={row.attachments} />
                    {canTreat && row.treatment && (
                      <TreatmentPanel
                        evaluationId={row.id}
                        treatment={row.treatment}
                        onSaved={(t) => updateTreatment(row.id, t)}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {shown && shown.length > visible && (
        <button type="button" className="btn" onClick={() => setVisible((n) => n + PAGE_SIZE)}>
          Mostrar mais ({shown.length - visible} restantes)
        </button>
      )}
    </div>
  );
}
