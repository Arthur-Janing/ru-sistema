import { useState } from 'react';
import { Camera } from 'lucide-react';
import { MealIcon } from '../../components/MealIcon';
import { formatDatePtBr, formatDateTimePtBr } from '../../lib/dates';
import { REPORT_TREATMENT_LABELS } from '../../lib/evaluation';
import { MEAL_SHORT_LABELS } from '../../lib/meals';
import {
  REPORT_CATEGORY_LABELS,
  REPORT_PRIORITY_LABELS,
  reportProtocol,
  slaInfo,
  treatmentOf,
} from '../../lib/reports';
import type { EvaluationRow } from '../../types';

const PAGE_SIZE = 30;

// RF08 — fila de denúncias em tabela: uma linha por denúncia, já na ordem
// de trabalho (abertas e mais graves antes). No celular cada linha vira um
// bloco com rótulos (.table--stack).
export function ReportTable({
  rows,
  now,
  onOpen,
}: {
  rows: EvaluationRow[];
  now: Date;
  onOpen: (id: string) => void;
}) {
  const [visible, setVisible] = useState(PAGE_SIZE);

  return (
    <div className="stack--tight">
      <div className="panel panel--flush table-wrap">
        <table className="table table--in-panel table--stack report-table">
          <thead>
            <tr>
              <th scope="col">Protocolo</th>
              <th scope="col">Relato</th>
              <th scope="col">Situação</th>
              <th scope="col">Prioridade</th>
              <th scope="col">Categoria</th>
              <th scope="col">Responsável</th>
              <th scope="col">Prazo</th>
              <th scope="col">Atualizada</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, visible).map((row) => {
              const t = treatmentOf(row);
              const sla = slaInfo(row, now);
              const protocol = reportProtocol(row);
              return (
                <tr key={row.id} className="report-table__row" onClick={() => onOpen(row.id)}>
                  <td data-label="Protocolo">
                    <button
                      type="button"
                      className="report-card__protocol"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(row.id);
                      }}
                      aria-label={`Abrir denúncia ${protocol}`}
                    >
                      {protocol}
                    </button>
                  </td>
                  <td data-label="Relato" className="report-table__text">
                    <span className="report-table__meal">
                      <span className={`meal-tone--${row.meal}`}>
                        <MealIcon meal={row.meal} size={13} />
                      </span>
                      {MEAL_SHORT_LABELS[row.meal]} · {formatDatePtBr(row.meal_date)}
                      {row.attachments.length > 0 && (
                        <span className="report-table__photos" title="Fotos anexadas">
                          · <Camera size={12} aria-hidden="true" /> {row.attachments.length}
                        </span>
                      )}
                    </span>
                    <span className="report-table__comment">{row.comment ?? 'Sem texto.'}</span>
                  </td>
                  <td data-label="Situação">
                    <span className={`badge badge--solid badge-treatment--${t.status}`}>
                      {REPORT_TREATMENT_LABELS[t.status]}
                    </span>
                  </td>
                  <td data-label="Prioridade">
                    <span className={`badge priority-badge priority-badge--${t.priority}`}>
                      {REPORT_PRIORITY_LABELS[t.priority]}
                    </span>
                  </td>
                  <td data-label="Categoria">
                    {t.category ? (
                      REPORT_CATEGORY_LABELS[t.category]
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td data-label="Responsável">
                    {t.assignee?.name ?? <span className="muted">Ninguém</span>}
                  </td>
                  <td data-label="Prazo">
                    <span className={`sla-chip sla-chip--${sla.tone}`}>{sla.label}</span>
                  </td>
                  <td data-label="Atualizada" className="muted">
                    {t.updatedAt ? formatDateTimePtBr(t.updatedAt) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > visible && (
        <button type="button" className="btn" onClick={() => setVisible((n) => n + PAGE_SIZE)}>
          Mostrar mais ({rows.length - visible} restantes)
        </button>
      )}
    </div>
  );
}
