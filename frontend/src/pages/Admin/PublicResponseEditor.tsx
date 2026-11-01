import { useState, type FormEvent } from 'react';
import { Megaphone, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDateTimePtBr } from '../../lib/dates';
import type { ReportTreatment } from '../../types';

const MAX_RESPONSE = 600;

type PublicFields = Pick<ReportTreatment, 'publicResponse' | 'publicResponseAt' | 'onMural'>;

interface Props {
  evaluationId: string;
  treatment: ReportTreatment;
  onSaved: (fields: PublicFields) => void;
}

// RF08 — o que quem denunciou lê ao consultar pelo código, e (resolvida) o
// que vai para o mural "você falou, nós fizemos" no app. Separado da
// anotação interna: aqui é texto público, sem nomes nem detalhes internos.
export function PublicResponseEditor({ evaluationId, treatment, onSaved }: Props) {
  const [text, setText] = useState(treatment.publicResponse ?? '');
  const [mural, setMural] = useState(treatment.onMural === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const resolved = treatment.status === 'resolvida';
  const dirty =
    text.trim() !== (treatment.publicResponse ?? '') || mural !== (treatment.onMural === true);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await api.patch<PublicFields>(`/evaluations/${evaluationId}/public-response`, {
        response: text.trim() || null,
        mural: mural && !!text.trim(),
      });
      onSaved(result);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a resposta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="stack--tight" onSubmit={submit}>
      <div className="field">
        <label htmlFor={`resposta-${evaluationId}`}>Resposta para quem denunciou</label>
        <textarea
          id={`resposta-${evaluationId}`}
          className="input"
          rows={3}
          maxLength={MAX_RESPONSE}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ex.: Reforçamos a higienização das bandejas e o uso de touca na cozinha."
        />
        <span className="field__hint">
          Pública: aparece para quem consultar pelo código. Não cite nomes nem detalhes internos.{' '}
          {text.length}/{MAX_RESPONSE}
        </span>
      </div>

      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={mural}
          disabled={!resolved}
          onChange={(e) => setMural(e.target.checked)}
        />
        <Megaphone size={16} aria-hidden="true" /> Publicar no mural “Você falou, nós fizemos”
      </label>
      {!resolved && <span className="muted small">O mural é só para denúncias já resolvidas.</span>}
      {treatment.publicResponseAt && (
        <span className="muted small">
          Última resposta em {formatDateTimePtBr(treatment.publicResponseAt)}
          {treatment.onMural ? ' · no mural' : ''}
        </span>
      )}

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      {saved && !dirty && (
        <p className="muted small" role="status">
          Resposta salva.
        </p>
      )}

      <div className="row row--wrap">
        <button type="submit" className="btn btn-secondary btn-sm" disabled={saving || !dirty}>
          {saving ? 'Salvando…' : 'Salvar resposta'}
        </button>
      </div>
    </form>
  );
}
