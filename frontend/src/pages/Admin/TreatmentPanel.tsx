import { useState, type FormEvent } from 'react';
import { ClipboardCheck, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDateTimePtBr } from '../../lib/dates';
import { REPORT_TREATMENT_LABELS, REPORT_TREATMENT_OPTIONS } from '../../lib/evaluation';
import type { ReportTreatment, ReportTreatmentStatus } from '../../types';

const MAX_TREATMENT_NOTE = 1000;

// RF08 — resposta à denúncia: o admin escolhe a situação (recebida → em
// apuração → resolvida) e anota o que foi feito. Fica visível para os outros
// admins, com quem e quando registrou. PATCH /evaluations/:id/treatment.
export function TreatmentPanel({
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
      // a anotação vira um evento na linha do tempo (sql/019): só manda se
      // mudou, para salvar só a situação não repetir a mesma anotação
      const trimmed = note.trim();
      const saved = await api.patch<ReportTreatment>(`/evaluations/${evaluationId}/treatment`, {
        status,
        ...(trimmed && trimmed !== (treatment.note ?? '') ? { note: trimmed } : {}),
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
    `${treatment.updatedByName ?? 'admin'} em ${formatDateTimePtBr(treatment.updatedAt)}`;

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
