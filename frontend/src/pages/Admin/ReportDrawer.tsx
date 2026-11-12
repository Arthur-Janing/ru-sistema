import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CircleDot,
  Flag,
  MessageSquareText,
  Sparkles,
  Tag,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { MealIcon } from '../../components/MealIcon';
import { api, ApiError } from '../../lib/api';
import { formatDatePtBr, formatDateTimePtBr } from '../../lib/dates';
import { REPORT_TREATMENT_LABELS, REPORT_TREATMENT_OPTIONS } from '../../lib/evaluation';
import { MEAL_LABELS } from '../../lib/meals';
import {
  isOpen,
  REPORT_CATEGORY_LABELS,
  REPORT_CATEGORY_OPTIONS,
  REPORT_PRIORITY_LABELS,
  REPORT_PRIORITY_OPTIONS,
  reportProtocol,
  slaInfo,
  suggestCategory,
  treatmentOf,
} from '../../lib/reports';
import type {
  EvaluationRow,
  Question,
  ReportCategory,
  ReportEvent,
  ReportPriority,
  ReportTreatment,
  ReportTreatmentStatus,
  ReportUpdate,
} from '../../types';
import { EvaluationAttachments } from './EvaluationAttachments';
import { EvaluationAnswers, EvaluationComment } from './EvaluationDetails';
import { PublicResponseEditor } from './PublicResponseEditor';

const MAX_NOTE = 1000;

export interface AdminOption {
  id: string;
  name: string;
}

interface Props {
  row: EvaluationRow;
  questionsById: Map<string, Question>;
  reasonLabels: Map<string, string>;
  admins: AdminOption[];
  me: AdminOption;
  now: Date;
  // situação já escolhida ao abrir (arrastar para "Resolvida" pede a anotação)
  initialStatus?: ReportTreatmentStatus;
  onSaved: (id: string, treatment: ReportTreatment) => void;
  onClose: () => void;
}

// RF08 — ficha da denúncia no estilo CRM: primeiro o relato (texto, fotos e
// respostas), depois a gestão (situação, prioridade, categoria — com
// sugestão pelo relato —, responsável, anotação), a resposta pública e a
// linha do tempo de tudo o que os admins fizeram (GET
// /evaluations/:id/report-events). Salvar manda só o que mudou (PATCH
// /evaluations/:id/treatment) e cada mudança vira um evento. Fechar com
// algo não salvo pergunta antes de descartar.
export function ReportDrawer({
  row,
  questionsById,
  reasonLabels,
  admins,
  me,
  now,
  initialStatus,
  onSaved,
  onClose,
}: Props) {
  const treatment = treatmentOf(row);
  const [status, setStatus] = useState<ReportTreatmentStatus>(initialStatus ?? treatment.status);
  const [priority, setPriority] = useState<ReportPriority>(treatment.priority);
  const [category, setCategory] = useState<ReportCategory | ''>(treatment.category ?? '');
  const [assigneeId, setAssigneeId] = useState(treatment.assignee?.id ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [events, setEvents] = useState<ReportEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [eventsVersion, setEventsVersion] = useState(0);
  // resposta pública digitada e não salva (PublicResponseEditor avisa)
  const [publicDirty, setPublicDirty] = useState(false);
  // tentou fechar com alterações não salvas: o rodapé pergunta antes
  const [confirmClose, setConfirmClose] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const onPublicDirty = useCallback((value: boolean) => setPublicDirty(value), []);

  useEffect(() => {
    let cancelled = false;
    api
      .get<ReportEvent[]>(`/evaluations/${row.id}/report-events`)
      .then((list) => {
        if (!cancelled) {
          setEvents(list);
          setEventsError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setEventsError(
            err instanceof ApiError ? err.message : 'Não foi possível carregar o histórico.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [row.id, eventsVersion]);

  // responsável atual e eu mesmo sempre na lista, mesmo se /auth/users falhou
  const assigneeOptions = useMemo(() => {
    const map = new Map(admins.map((a) => [a.id, a.name]));
    map.set(me.id, me.name);
    if (treatment.assignee) map.set(treatment.assignee.id, treatment.assignee.name);
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [admins, me, treatment.assignee]);

  function buildUpdate(): ReportUpdate {
    const update: ReportUpdate = {};
    if (status !== treatment.status) update.status = status;
    if (priority !== treatment.priority) update.priority = priority;
    if ((category || null) !== treatment.category) update.category = category || null;
    if ((assigneeId || null) !== (treatment.assignee?.id ?? null)) {
      update.assigneeId = assigneeId || null;
    }
    if (note.trim()) update.note = note.trim();
    return update;
  }

  const pending = buildUpdate();
  const dirty = Object.keys(pending).length > 0;
  const resolving = status === 'resolvida' && treatment.status !== 'resolvida';
  const unsaved = dirty || publicDirty;
  // categoria pelo relato, enquanto ninguém escolheu uma
  const suggestion = category === '' ? suggestCategory(row.comment) : null;

  // escolheu "Resolvida": o próximo passo é dizer o que foi feito
  useEffect(() => {
    if (resolving) noteRef.current?.focus();
  }, [resolving]);

  // fechar (botão, Esc ou fundo) com alterações não salvas pergunta antes
  function requestClose() {
    if (unsaved) setConfirmClose(true);
    else onClose();
  }

  async function save(update: ReportUpdate) {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await api.patch<ReportTreatment>(`/evaluations/${row.id}/treatment`, update);
      onSaved(row.id, result);
      // só o que foi enviado volta ao que o servidor gravou: antes, "Assumir"
      // apagava a anotação já digitada (e desfazia prioridade/categoria
      // escolhidas) sem salvar nada disso
      if (update.status !== undefined) setStatus(result.status);
      if (update.priority !== undefined) setPriority(result.priority);
      if (update.category !== undefined) setCategory(result.category ?? '');
      if (update.assigneeId !== undefined) setAssigneeId(result.assignee?.id ?? '');
      if (update.note !== undefined) setNote('');
      setSaved(true);
      setEventsVersion((v) => v + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar as alterações.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    // fechar o chamado sem dizer o que foi feito não deixa rastro para a CIAE
    if (resolving && !note.trim()) {
      setError('Para resolver, descreva o que foi feito na anotação.');
      return;
    }
    save(pending);
  }

  // um clique: fico responsável e, se ainda estava recebida, começa a apuração
  function takeOver() {
    const update: ReportUpdate = { assigneeId: me.id };
    if (treatment.status === 'recebida') update.status = 'em_apuracao';
    save(update);
  }

  const sla = slaInfo(row, now);
  const dueLabel = sla.dueAt.toLocaleDateString('pt-BR');
  const protocol = reportProtocol(row);
  const ids = {
    priority: `report-priority-${row.id}`,
    category: `report-category-${row.id}`,
    assignee: `report-assignee-${row.id}`,
    note: `report-note-${row.id}`,
    status: `report-status-${row.id}`,
  };

  return (
    <Dialog
      open
      variant="drawer"
      title={`Denúncia ${protocol}`}
      onClose={requestClose}
      actions={
        confirmClose && unsaved ? (
          <div className="report-drawer__confirm" role="alert">
            <span>
              Há alterações não salvas{publicDirty && !dirty ? ' na resposta pública' : ''}.
            </span>
            <button type="button" className="btn" onClick={() => setConfirmClose(false)}>
              Continuar editando
            </button>
            <button type="button" className="btn btn-danger" onClick={onClose}>
              Descartar e fechar
            </button>
          </div>
        ) : (
          <button type="button" className="btn" onClick={requestClose}>
            Fechar
          </button>
        )
      }
    >
      <div className="report-drawer__summary">
        <div className="row row--wrap" style={{ gap: '0.4rem' }}>
          <span className={`badge badge--solid badge-treatment--${treatment.status}`}>
            {REPORT_TREATMENT_LABELS[treatment.status]}
          </span>
          <span className={`badge priority-badge priority-badge--${treatment.priority}`}>
            <Flag size={12} aria-hidden="true" /> {REPORT_PRIORITY_LABELS[treatment.priority]}
          </span>
          <span className={`sla-chip sla-chip--${sla.tone}`}>
            <CalendarClock size={13} aria-hidden="true" /> {sla.label}
          </span>
        </div>
        <p className="report-drawer__meal">
          <span className={`meal-tone--${row.meal}`}>
            <MealIcon meal={row.meal} size={15} />
          </span>
          {MEAL_LABELS[row.meal]} de {formatDatePtBr(row.meal_date)}
          <span className="muted"> · enviada em {formatDateTimePtBr(row.created_at)}</span>
        </p>
        {isOpen(treatment.status) && (
          <p className="muted small">
            {sla.state === 'atrasada' ? 'Prazo era' : 'Prazo de tratamento:'} {dueLabel} (7 dias
            após o envio)
          </p>
        )}
      </div>

      <section className="report-drawer__section" aria-labelledby={`report-relato-${row.id}`}>
        <h3 id={`report-relato-${row.id}`}>Relato</h3>
        {row.comment ? (
          <EvaluationComment comment={row.comment} kind="denuncia" />
        ) : (
          <p className="muted">Denúncia sem texto.</p>
        )}
        <EvaluationAttachments attachments={row.attachments} />
        {row.evaluation_answers.length > 0 && (
          <details>
            <summary className="details-summary">
              Respostas da avaliação ({row.evaluation_answers.length})
            </summary>
            <EvaluationAnswers
              answers={row.evaluation_answers}
              questionsById={questionsById}
              reasonLabels={reasonLabels}
            />
          </details>
        )}
      </section>

      <section className="report-drawer__section" aria-labelledby={`${ids.status}-title`}>
        <div className="report-drawer__section-head">
          <h3 id={`${ids.status}-title`}>Gestão</h3>
          {isOpen(treatment.status) && treatment.assignee?.id !== me.id && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={takeOver}
              disabled={saving}
            >
              <UserRound size={15} />
              {treatment.status === 'recebida' ? 'Assumir e iniciar apuração' : 'Assumir'}
            </button>
          )}
        </div>

        <form className="report-drawer__form" onSubmit={handleSubmit}>
          <div className="field">
            <label id={ids.status}>Situação</label>
            <div className="segmented" role="group" aria-labelledby={ids.status}>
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

          <div className="report-drawer__grid">
            <div className="field">
              <label htmlFor={ids.priority}>Prioridade</label>
              <select
                id={ids.priority}
                className="input"
                value={priority}
                onChange={(e) => setPriority(e.target.value as ReportPriority)}
              >
                {REPORT_PRIORITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={ids.category}>Categoria</label>
              <select
                id={ids.category}
                className="input"
                value={category}
                onChange={(e) => setCategory(e.target.value as ReportCategory | '')}
              >
                <option value="">Sem categoria</option>
                {REPORT_CATEGORY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              {suggestion && (
                <button
                  type="button"
                  className="link-button report-suggestion"
                  onClick={() => setCategory(suggestion)}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  Usar sugestão: {REPORT_CATEGORY_LABELS[suggestion]}
                </button>
              )}
            </div>
            <div className="field">
              <label htmlFor={ids.assignee}>Responsável</label>
              <select
                id={ids.assignee}
                className="input"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
              >
                <option value="">Ninguém</option>
                {assigneeOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id === me.id ? `${a.name} (eu)` : a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor={ids.note}>
              {resolving ? 'O que foi feito (obrigatório para resolver)' : 'Nova anotação'}
            </label>
            <textarea
              id={ids.note}
              ref={noteRef}
              className="input"
              rows={3}
              maxLength={MAX_NOTE}
              placeholder={
                resolving
                  ? 'Ex.: equipe orientada, limpeza reforçada no dia seguinte.'
                  : 'Ex.: falei com a nutricionista, aguardando retorno da empresa.'
              }
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                // Ctrl/Cmd + Enter salva sem tirar a mão do teclado
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              aria-invalid={error !== null && resolving && !note.trim()}
            />
            <span className="field__hint">
              {note.length}/{MAX_NOTE} · fica na linha do tempo, com seu nome · Ctrl+Enter salva
            </span>
          </div>

          {error && (
            <p className="notice notice--error" role="alert">
              <TriangleAlert size={18} />
              {error}
            </p>
          )}
          {saved && !dirty && (
            <p className="muted small" role="status">
              Alterações salvas.
            </p>
          )}

          <div className="row row--wrap">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !dirty}>
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </button>
          </div>
        </form>
      </section>

      <section className="report-drawer__section" aria-labelledby={`report-publica-${row.id}`}>
        <h3 id={`report-publica-${row.id}`}>Resposta pública</h3>
        <PublicResponseEditor
          evaluationId={row.id}
          treatment={treatment}
          category={category || null}
          comment={row.comment}
          onSaved={(fields) => onSaved(row.id, { ...treatment, ...fields })}
          onDirtyChange={onPublicDirty}
        />
      </section>

      <section className="report-drawer__section" aria-labelledby={`report-timeline-${row.id}`}>
        <h3 id={`report-timeline-${row.id}`}>Linha do tempo</h3>
        {eventsError && (
          <p className="notice notice--error">
            <TriangleAlert size={18} />
            {eventsError}
          </p>
        )}
        {!events && !eventsError && <div className="skeleton" style={{ height: 60 }} />}
        {events && <ReportTimeline events={events} createdAt={row.created_at} />}
      </section>
    </Dialog>
  );
}

const EVENT_ICONS = {
  situacao: CircleDot,
  prioridade: Flag,
  categoria: Tag,
  responsavel: UserRound,
  anotacao: MessageSquareText,
} as const;

function valueLabel(kind: ReportEvent['kind'], value: string | null) {
  if (value === null) {
    return kind === 'responsavel' ? 'ninguém' : kind === 'categoria' ? 'sem categoria' : '—';
  }
  if (kind === 'situacao') return REPORT_TREATMENT_LABELS[value as ReportTreatmentStatus] ?? value;
  if (kind === 'prioridade') return REPORT_PRIORITY_LABELS[value as ReportPriority] ?? value;
  if (kind === 'categoria') return REPORT_CATEGORY_LABELS[value as ReportCategory] ?? value;
  return value;
}

const EVENT_TITLES: Record<ReportEvent['kind'], string> = {
  situacao: 'Situação',
  prioridade: 'Prioridade',
  categoria: 'Categoria',
  responsavel: 'Responsável',
  anotacao: 'Anotação',
};

// Do mais recente para o mais antigo, terminando no recebimento da denúncia.
export function ReportTimeline({
  events,
  createdAt,
}: {
  events: ReportEvent[];
  createdAt: string;
}) {
  const ordered = [...events].reverse();
  return (
    <ol className="timeline">
      {ordered.map((event) => {
        const Icon = EVENT_ICONS[event.kind];
        return (
          <li key={event.id} className={`timeline__item timeline__item--${event.kind}`}>
            <span className="timeline__dot" aria-hidden="true">
              <Icon size={13} />
            </span>
            <div className="timeline__body">
              <p className="timeline__title">
                <strong>{EVENT_TITLES[event.kind]}</strong>
                {event.kind !== 'anotacao' && (
                  <span className="timeline__change">
                    {valueLabel(event.kind, event.from)}
                    <ArrowRight size={12} aria-label="para" />
                    {valueLabel(event.kind, event.to)}
                  </span>
                )}
              </p>
              {event.note && <p className="timeline__note">{event.note}</p>}
              <p className="timeline__meta">
                {event.actorName ?? 'Admin removido'} · {formatDateTimePtBr(event.createdAt)}
              </p>
            </div>
          </li>
        );
      })}
      <li className="timeline__item timeline__item--origem">
        <span className="timeline__dot" aria-hidden="true">
          <TriangleAlert size={13} />
        </span>
        <div className="timeline__body">
          <p className="timeline__title">
            <strong>Denúncia recebida</strong>
          </p>
          <p className="timeline__meta">Anônima · {formatDateTimePtBr(createdAt)}</p>
        </div>
      </li>
    </ol>
  );
}
