import { useState, type DragEvent } from 'react';
import { CalendarClock, Camera, Flag, Tag, UserRound } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { formatDatePtBr } from '../../lib/dates';
import { MEAL_SHORT_LABELS } from '../../lib/meals';
import {
  REPORT_CATEGORY_LABELS,
  REPORT_PRIORITY_LABELS,
  reportProtocol,
  slaInfo,
  treatmentOf,
} from '../../lib/reports';
import { initials } from '../../lib/text';
import type { EvaluationRow, ReportTreatmentStatus } from '../../types';

// Colunas do funil, na ordem do fluxo (sql/014).
const COLUMNS: { status: ReportTreatmentStatus; title: string; hint: string }[] = [
  { status: 'recebida', title: 'Recebidas', hint: 'Aguardando triagem' },
  { status: 'em_apuracao', title: 'Em apuração', hint: 'Sendo tratadas' },
  { status: 'resolvida', title: 'Resolvidas', hint: 'Concluídas no período' },
];

// Próximo passo de cada coluna (botão rápido no card — o caminho do teclado e
// do celular, onde arrastar não é prático).
const NEXT_STEP: Record<ReportTreatmentStatus, { to: ReportTreatmentStatus; label: string }> = {
  recebida: { to: 'em_apuracao', label: 'Iniciar apuração' },
  em_apuracao: { to: 'resolvida', label: 'Resolver' },
  resolvida: { to: 'em_apuracao', label: 'Reabrir' },
};

// resolvidas acumulam: a coluna mostra as mais recentes e expande sob demanda
const RESOLVED_PAGE = 12;

interface Props {
  rows: EvaluationRow[];
  now: Date;
  busyId: string | null;
  onOpen: (id: string) => void;
  onMove: (id: string, status: ReportTreatmentStatus) => void;
}

// RF08 — quadro (kanban) das denúncias por situação. Arrastar um card para
// outra coluna muda a situação; o card abre a ficha completa.
export function ReportBoard({ rows, now, busyId, onOpen, onMove }: Props) {
  const [dragOver, setDragOver] = useState<ReportTreatmentStatus | null>(null);
  const [resolvedVisible, setResolvedVisible] = useState(RESOLVED_PAGE);

  function handleDrop(e: DragEvent, status: ReportTreatmentStatus) {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData('text/plain');
    const row = rows.find((r) => r.id === id);
    if (row && treatmentOf(row).status !== status) onMove(id, status);
  }

  return (
    <div className="report-board">
      {COLUMNS.map((column) => {
        const all = rows.filter((r) => treatmentOf(r).status === column.status);
        const items = column.status === 'resolvida' ? all.slice(0, resolvedVisible) : all;
        return (
          <section
            key={column.status}
            className={`report-column report-column--${column.status}${
              dragOver === column.status ? ' report-column--over' : ''
            }`}
            aria-labelledby={`coluna-${column.status}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(column.status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(null);
            }}
            onDrop={(e) => handleDrop(e, column.status)}
          >
            <header className="report-column__head">
              <h3 id={`coluna-${column.status}`}>
                {column.title} <span className="report-column__count">{all.length}</span>
              </h3>
              <span className="muted small">{column.hint}</span>
            </header>
            {all.length === 0 ? (
              <p className="report-column__empty">Nenhuma denúncia aqui.</p>
            ) : (
              <ul className="report-column__list">
                {items.map((row) => (
                  <li key={row.id}>
                    <ReportCard
                      row={row}
                      now={now}
                      busy={busyId === row.id}
                      onOpen={() => onOpen(row.id)}
                      onMove={(status) => onMove(row.id, status)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {all.length > items.length && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setResolvedVisible((n) => n + RESOLVED_PAGE)}
              >
                Mostrar mais ({all.length - items.length})
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ReportCard({
  row,
  now,
  busy,
  onOpen,
  onMove,
}: {
  row: EvaluationRow;
  now: Date;
  busy: boolean;
  onOpen: () => void;
  onMove: (status: ReportTreatmentStatus) => void;
}) {
  const t = treatmentOf(row);
  const sla = slaInfo(row, now);
  const next = NEXT_STEP[t.status];
  const protocol = reportProtocol(row);

  return (
    <article
      className={`report-card report-card--${t.priority}${busy ? ' report-card--busy' : ''}`}
      draggable={!busy}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', row.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={(e) => {
        // os botões do card têm ação própria
        if (!(e.target as HTMLElement).closest('button')) onOpen();
      }}
      aria-busy={busy}
    >
      <div className="report-card__top">
        <button
          type="button"
          className="report-card__protocol"
          onClick={onOpen}
          aria-label={`Abrir denúncia ${protocol}`}
        >
          {protocol}
        </button>
        <span className={`badge priority-badge priority-badge--${t.priority}`}>
          <Flag size={11} aria-hidden="true" /> {REPORT_PRIORITY_LABELS[t.priority]}
        </span>
      </div>

      <p className="report-card__meal">
        <span className={`meal-tone--${row.meal}`}>
          <MealIcon meal={row.meal} size={14} />
        </span>
        {MEAL_SHORT_LABELS[row.meal]} · {formatDatePtBr(row.meal_date)}
      </p>

      <p className="report-card__text">{row.comment ? `“${row.comment}”` : 'Sem texto.'}</p>

      <div className="report-card__chips">
        <span className={`sla-chip sla-chip--${sla.tone}`}>
          <CalendarClock size={12} aria-hidden="true" /> {sla.label}
        </span>
        <span className={`tag-chip${t.category ? '' : ' tag-chip--empty'}`}>
          <Tag size={11} aria-hidden="true" />
          {t.category ? REPORT_CATEGORY_LABELS[t.category] : 'Sem categoria'}
        </span>
        {row.attachments.length > 0 && (
          <span className="tag-chip" title="Fotos anexadas">
            <Camera size={11} aria-hidden="true" /> {row.attachments.length}
          </span>
        )}
      </div>

      <div className="report-card__foot">
        {t.assignee ? (
          <span className="report-card__assignee">
            <span className="avatar-chip avatar-chip--sm" aria-hidden="true">
              {initials(t.assignee.name) || '?'}
            </span>
            {t.assignee.name}
          </span>
        ) : (
          <span className="report-card__assignee report-card__assignee--none">
            <UserRound size={13} aria-hidden="true" /> Sem responsável
          </span>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost report-card__next"
          onClick={() => onMove(next.to)}
          disabled={busy}
        >
          {next.label}
        </button>
      </div>
    </article>
  );
}
