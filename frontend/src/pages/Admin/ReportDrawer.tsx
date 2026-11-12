import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CircleDot,
  Flag,
  Megaphone,
  MessageSquareText,
  RotateCcw,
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
const MAX_RESPONSE = 600;
// mesmo limite do backend e do check no SQL (sql/033)
const MAX_SUMMARY = 300;

export interface AdminOption {
  id: string;
  name: string;
}

type PublicFields = Pick<
  ReportTreatment,
  'publicResponse' | 'publicResponseAt' | 'publicSummary' | 'onMural'
>;
// onde o erro aparece: junto do bloco em que a pessoa estava mexendo
type Area = 'etapa' | 'classificacao' | 'anotacao';

interface Props {
  row: EvaluationRow;
  questionsById: Map<string, Question>;
  reasonLabels: Map<string, string>;
  admins: AdminOption[];
  me: AdminOption;
  now: Date;
  // situação já escolhida ao abrir (arrastar para "Resolvida" abre a conclusão)
  initialStatus?: ReportTreatmentStatus;
  onSaved: (id: string, treatment: ReportTreatment) => void;
  onClose: () => void;
}

// RF08 — ficha da denúncia, na ordem em que se trabalha nela: primeiro o
// relato (o que a pessoa contou, com fotos), depois o próximo passo da etapa
// em que ela está (triagem → apuração → conclusão), a classificação, a
// resposta pública e o histórico com as anotações internas.
//
// Não há um "Salvar" geral: cada ação grava na hora (PATCH
// /evaluations/:id/treatment só com o que mudou) e vira um evento na linha do
// tempo. Concluir junta, num passo só, o que foi feito (interno) e a resposta
// para quem denunciou (PATCH /evaluations/:id/public-response). Fechar com
// algo digitado e não salvo pergunta antes de descartar.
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
  const open = isOpen(treatment.status);

  const [priority, setPriority] = useState<ReportPriority>(treatment.priority);
  const [category, setCategory] = useState<ReportCategory | ''>(treatment.category ?? '');
  const [assigneeId, setAssigneeId] = useState(treatment.assignee?.id ?? '');
  const [note, setNote] = useState('');

  // conclusão: o que foi feito (interno) + resposta para quem denunciou
  const [concluding, setConcluding] = useState(initialStatus === 'resolvida' && open);
  const [doneNote, setDoneNote] = useState('');
  const [publicText, setPublicText] = useState(treatment.publicResponse ?? '');
  const [mural, setMural] = useState(treatment.onMural === true);
  // resumo público do que foi relatado: o mural só publica com ele (sql/033)
  const [summary, setSummary] = useState(treatment.publicSummary ?? '');
  // resposta pública digitada na conclusão que não chegou a ser salva: volta
  // para o editor de baixo, para a pessoa não redigitar
  const [publicDraft, setPublicDraft] = useState<string | undefined>(undefined);
  const [publicVersion, setPublicVersion] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ area: Area; message: string } | null>(null);
  const [savedArea, setSavedArea] = useState<Area | null>(null);
  const [events, setEvents] = useState<ReportEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [eventsVersion, setEventsVersion] = useState(0);
  // uma gravação por vez, na ordem dos cliques: trocar dois campos em
  // seguida não deixa a resposta mais lenta sobrescrever a mais nova
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // resposta pública digitada e não salva (PublicResponseEditor avisa)
  const [publicDirty, setPublicDirty] = useState(false);
  // tentou fechar com algo não salvo: o rodapé pergunta antes
  const [confirmClose, setConfirmClose] = useState(false);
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

  // responsável atual e eu mesmo sempre na lista, mesmo se /auth/assignees falhou
  const assigneeOptions = useMemo(() => {
    const map = new Map(admins.map((a) => [a.id, a.name]));
    map.set(me.id, me.name);
    if (treatment.assignee) map.set(treatment.assignee.id, treatment.assignee.name);
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [admins, me, treatment.assignee]);

  // Grava e devolve o tratamento novo (ou null se falhou, com o erro na área).
  function patch(update: ReportUpdate, area: Area): Promise<ReportTreatment | null> {
    const run = async () => {
      setBusy(true);
      setError(null);
      setSavedArea(null);
      try {
        const result = await api.patch<ReportTreatment>(`/evaluations/${row.id}/treatment`, update);
        onSaved(row.id, result);
        // os seletores acompanham o que o servidor gravou
        setPriority(result.priority);
        setCategory(result.category ?? '');
        setAssigneeId(result.assignee?.id ?? '');
        setSavedArea(area);
        setEventsVersion((v) => v + 1);
        return result;
      } catch (err) {
        setError({
          area,
          message: err instanceof ApiError ? err.message : 'Não foi possível salvar.',
        });
        // o seletor volta para o que está valendo de verdade
        setPriority(treatment.priority);
        setCategory(treatment.category ?? '');
        setAssigneeId(treatment.assignee?.id ?? '');
        return null;
      } finally {
        setBusy(false);
      }
    };
    const next = queue.current.then(run, run);
    queue.current = next;
    return next;
  }

  // Triagem → apuração. Sem responsável, quem inicia assume.
  function startInvestigation() {
    const update: ReportUpdate = { status: 'em_apuracao' };
    if (!treatment.assignee) update.assigneeId = me.id;
    patch(update, 'etapa');
  }

  async function conclude(e: FormEvent) {
    e.preventDefault();
    const done = doneNote.trim();
    // fechar o chamado sem dizer o que foi feito não deixa rastro para a CIAE
    if (!done) {
      setError({ area: 'etapa', message: 'Para concluir, descreva o que foi feito.' });
      return;
    }
    const response = publicText.trim();
    const toMural = mural && !!response;
    const publicSummary = summary.trim();
    // o backend recusa o mural sem o resumo: avisa antes de concluir
    if (toMural && !publicSummary) {
      setError({
        area: 'etapa',
        message: 'Para publicar no mural, escreva o que foi relatado.',
      });
      return;
    }
    const result = await patch({ status: 'resolvida', note: done }, 'etapa');
    if (!result) return;

    const responseChanged = response !== (treatment.publicResponse ?? '');
    const muralChanged = toMural !== (treatment.onMural === true);
    const summaryChanged = toMural && publicSummary !== (treatment.publicSummary ?? '');
    if (responseChanged || muralChanged || summaryChanged) {
      try {
        const fields = await api.patch<PublicFields>(`/evaluations/${row.id}/public-response`, {
          response: response || null,
          // sem mural, o resumo salvo fica como está
          ...(toMural ? { summary: publicSummary } : {}),
          mural: toMural,
        });
        onSaved(row.id, { ...result, ...fields });
      } catch (err) {
        setPublicDraft(response);
        setError({
          area: 'etapa',
          message: `A denúncia foi concluída, mas a resposta para quem denunciou não foi salva${
            err instanceof ApiError ? ` (${err.message})` : ''
          }. Tente de novo em “Resposta pública”, logo abaixo.`,
        });
      }
    }
    setConcluding(false);
    setDoneNote('');
    setPublicVersion((v) => v + 1);
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    const text = note.trim();
    if (!text) return;
    if (await patch({ note: text }, 'anotacao')) setNote('');
  }

  const sla = slaInfo(row, now);
  const dueLabel = sla.dueAt.toLocaleDateString('pt-BR');
  const protocol = reportProtocol(row);
  // categoria pelo relato, enquanto ninguém escolheu uma
  const suggestion = category === '' ? suggestCategory(row.comment) : null;
  const original = row.comment?.trim() ?? '';
  // texto digitado que se perderia ao fechar (a classificação grava na hora)
  // (na conclusão o editor de resposta pública não está na tela)
  const unsaved = concluding ? !!doneNote.trim() || !!note.trim() : publicDirty || !!note.trim();

  // fechar (botão, Esc ou fundo) com algo não salvo pergunta antes
  function requestClose() {
    if (unsaved) setConfirmClose(true);
    else onClose();
  }
  const ids = {
    priority: `report-priority-${row.id}`,
    category: `report-category-${row.id}`,
    assignee: `report-assignee-${row.id}`,
    note: `report-note-${row.id}`,
    done: `report-done-${row.id}`,
    response: `report-response-${row.id}`,
    summary: `report-summary-${row.id}`,
  };
  const stepIndex = REPORT_TREATMENT_OPTIONS.findIndex((o) => o.value === treatment.status);

  function areaError(area: Area) {
    return (
      error?.area === area && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error.message}
        </p>
      )
    );
  }

  return (
    <Dialog
      open
      variant="drawer"
      title={`Denúncia ${protocol}`}
      onClose={requestClose}
      actions={
        confirmClose && unsaved ? (
          <div className="report-drawer__confirm" role="alert">
            <span>Há alterações não salvas.</span>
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
        <ol className="report-steps" aria-label="Etapas do tratamento">
          {REPORT_TREATMENT_OPTIONS.map((o, i) => (
            <li
              key={o.value}
              className={`report-steps__step${
                i < stepIndex ? ' report-steps__step--done' : ''
              }${i === stepIndex ? ` report-steps__step--current report-steps__step--${o.value}` : ''}`}
              aria-current={i === stepIndex ? 'step' : undefined}
            >
              <span className="report-steps__mark" aria-hidden="true">
                {i < stepIndex || (i === stepIndex && !open) ? <Check size={12} /> : i + 1}
              </span>
              {o.label}
            </li>
          ))}
        </ol>
        <div className="row row--wrap" style={{ gap: '0.4rem' }}>
          <span className={`sla-chip sla-chip--${sla.tone}`}>
            <CalendarClock size={13} aria-hidden="true" /> {sla.label}
          </span>
          {open && (
            <span className="muted small">
              {sla.state === 'atrasada' ? 'prazo era' : 'prazo até'} {dueLabel} (7 dias após o
              envio)
            </span>
          )}
        </div>
      </div>

      <section className="report-drawer__section" aria-labelledby={`report-relato-${row.id}`}>
        <h3 id={`report-relato-${row.id}`}>O que foi relatado</h3>
        <p className="report-drawer__meal">
          <span className={`meal-tone--${row.meal}`}>
            <MealIcon meal={row.meal} size={15} />
          </span>
          {MEAL_LABELS[row.meal]} de {formatDatePtBr(row.meal_date)}
          <span className="muted">
            {' '}
            · enviada em {formatDateTimePtBr(row.created_at)} · anônima
          </span>
        </p>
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

      <section
        className={`report-next report-next--${concluding ? 'concluir' : treatment.status}`}
        aria-labelledby={`report-next-${row.id}`}
      >
        <span className="eyebrow eyebrow--blue">Próximo passo</span>

        {concluding ? (
          <form className="report-drawer__form" onSubmit={conclude}>
            <h3 id={`report-next-${row.id}`}>Concluir a denúncia</h3>
            <div className="field">
              <label htmlFor={ids.done}>O que foi feito</label>
              <textarea
                id={ids.done}
                className="input"
                rows={3}
                maxLength={MAX_NOTE}
                placeholder="Ex.: equipe orientada, limpeza reforçada no dia seguinte."
                value={doneNote}
                onChange={(e) => setDoneNote(e.target.value)}
                aria-invalid={error?.area === 'etapa' && !doneNote.trim()}
              />
              <span className="field__hint">
                Interno e obrigatório: só a equipe do painel vê. {doneNote.length}/{MAX_NOTE}
              </span>
            </div>
            <div className="field">
              <label htmlFor={ids.response}>Resposta para quem denunciou (opcional)</label>
              <textarea
                id={ids.response}
                className="input"
                rows={3}
                maxLength={MAX_RESPONSE}
                placeholder="Ex.: Reforçamos a higienização das bandejas e o uso de touca na cozinha."
                value={publicText}
                onChange={(e) => setPublicText(e.target.value)}
              />
              <span className="field__hint">
                Pública: aparece para quem consultar pelo código. Não cite nomes nem detalhes
                internos. {publicText.length}/{MAX_RESPONSE}
              </span>
            </div>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={mural && !!publicText.trim()}
                disabled={!publicText.trim()}
                onChange={(e) => setMural(e.target.checked)}
              />
              <Megaphone size={16} aria-hidden="true" /> Publicar a resposta no mural “Você falou,
              nós fizemos”
            </label>
            {mural && !!publicText.trim() && (
              <div className="field">
                <label htmlFor={ids.summary}>O que foi relatado (resumo público)</label>
                <textarea
                  id={ids.summary}
                  className="input"
                  rows={2}
                  maxLength={MAX_SUMMARY}
                  placeholder="Ex.: Bandejas chegando molhadas e com resto de comida no almoço."
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  aria-invalid={error?.area === 'etapa' && !summary.trim()}
                />
                <span className="field__hint">
                  Aparece no mural, acima da resposta. Não cite nomes, horários nem detalhes que
                  identifiquem alguém. {summary.length}/{MAX_SUMMARY}
                </span>
                {original && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setSummary(original.slice(0, MAX_SUMMARY))}
                  >
                    Usar o texto do relato para revisar
                  </button>
                )}
              </div>
            )}
            {areaError('etapa')}
            <div className="row row--wrap">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Check size={16} /> {busy ? 'Concluindo…' : 'Concluir denúncia'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => {
                  setConcluding(false);
                  setError(null);
                }}
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <>
            {treatment.status === 'recebida' && (
              <>
                <h3 id={`report-next-${row.id}`}>Fazer a triagem</h3>
                <p className="report-next__text">
                  Leia o relato, ajuste a classificação abaixo e inicie a apuração
                  {treatment.assignee
                    ? `. Responsável: ${treatment.assignee.name}.`
                    : ' — você fica como responsável.'}
                </p>
                <div className="row row--wrap">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={startInvestigation}
                    disabled={busy}
                  >
                    <UserRound size={16} />
                    {treatment.assignee ? 'Iniciar apuração' : 'Assumir e iniciar apuração'}
                  </button>
                </div>
              </>
            )}
            {treatment.status === 'em_apuracao' && (
              <>
                <h3 id={`report-next-${row.id}`}>Apurar e concluir</h3>
                <p className="report-next__text">
                  {treatment.assignee
                    ? `Em apuração com ${treatment.assignee.id === me.id ? 'você' : treatment.assignee.name}.`
                    : 'Em apuração, ainda sem responsável.'}{' '}
                  Registre o andamento nas anotações; quando terminar, conclua dizendo o que foi
                  feito.
                </p>
                <div className="row row--wrap">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setConcluding(true);
                      setError(null);
                    }}
                    disabled={busy}
                  >
                    <Check size={16} /> Concluir denúncia
                  </button>
                  {!treatment.assignee && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => patch({ assigneeId: me.id }, 'etapa')}
                      disabled={busy}
                    >
                      <UserRound size={16} /> Assumir
                    </button>
                  )}
                </div>
              </>
            )}
            {treatment.status === 'resolvida' && (
              <>
                <h3 id={`report-next-${row.id}`}>Denúncia concluída</h3>
                <p className="report-next__text">
                  {treatment.resolvedAt
                    ? `Resolvida em ${formatDateTimePtBr(treatment.resolvedAt)}. `
                    : ''}
                  {treatment.publicResponse
                    ? treatment.onMural
                      ? 'Quem denunciou já tem resposta, e ela está no mural.'
                      : 'Quem denunciou já tem resposta.'
                    : 'Quem denunciou ainda não tem resposta — escreva em “Resposta pública”, abaixo.'}
                </p>
                <div className="row row--wrap">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => patch({ status: 'em_apuracao' }, 'etapa')}
                    disabled={busy}
                  >
                    <RotateCcw size={15} /> Reabrir denúncia
                  </button>
                </div>
              </>
            )}
            {areaError('etapa')}
          </>
        )}
      </section>

      <section className="report-drawer__section" aria-labelledby={`report-class-${row.id}`}>
        <div className="report-drawer__section-head">
          <h3 id={`report-class-${row.id}`}>Classificação</h3>
          <span className="muted small" role="status">
            {savedArea === 'classificacao' ? 'Salvo.' : 'Salva ao escolher.'}
          </span>
        </div>
        <div className="report-drawer__grid">
          <div className="field">
            <label htmlFor={ids.priority}>Prioridade</label>
            <select
              id={ids.priority}
              className="input"
              value={priority}
              onChange={(e) => {
                const value = e.target.value as ReportPriority;
                setPriority(value);
                patch({ priority: value }, 'classificacao');
              }}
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
              onChange={(e) => {
                const value = e.target.value as ReportCategory | '';
                setCategory(value);
                patch({ category: value || null }, 'classificacao');
              }}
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
                disabled={busy}
                onClick={() => {
                  setCategory(suggestion);
                  patch({ category: suggestion }, 'classificacao');
                }}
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
              onChange={(e) => {
                setAssigneeId(e.target.value);
                patch({ assigneeId: e.target.value || null }, 'classificacao');
              }}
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
        {areaError('classificacao')}
      </section>

      {!concluding && (
        <section className="report-drawer__section" aria-labelledby={`report-publica-${row.id}`}>
          <div className="report-drawer__section-head">
            <h3 id={`report-publica-${row.id}`}>Resposta pública</h3>
            <span className="badge badge-blue">Visível para quem denunciou</span>
          </div>
          <PublicResponseEditor
            key={publicVersion}
            evaluationId={row.id}
            treatment={treatment}
            initialText={publicDraft}
            category={category || null}
            comment={row.comment}
            onSaved={(fields) => onSaved(row.id, { ...treatment, ...fields })}
            onDirtyChange={onPublicDirty}
          />
        </section>
      )}

      <section className="report-drawer__section" aria-labelledby={`report-timeline-${row.id}`}>
        <div className="report-drawer__section-head">
          <h3 id={`report-timeline-${row.id}`}>Anotações e histórico</h3>
          <span className="badge">Só a equipe vê</span>
        </div>
        <form className="report-drawer__form" onSubmit={addNote}>
          <div className="field">
            <label htmlFor={ids.note}>Nova anotação</label>
            <textarea
              id={ids.note}
              className="input"
              rows={2}
              maxLength={MAX_NOTE}
              placeholder="Ex.: falei com a nutricionista, aguardando retorno da empresa."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                // Ctrl/Cmd + Enter registra sem tirar a mão do teclado
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <span className="field__hint">
              {note.length}/{MAX_NOTE} · entra no histórico com seu nome · Ctrl+Enter registra
            </span>
          </div>
          {areaError('anotacao')}
          <div className="row row--wrap">
            <button
              type="submit"
              className="btn btn-secondary btn-sm"
              disabled={busy || !note.trim()}
            >
              <MessageSquareText size={15} /> Adicionar anotação
            </button>
            {savedArea === 'anotacao' && !note && (
              <span className="muted small" role="status">
                Anotação registrada.
              </span>
            )}
          </div>
        </form>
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
