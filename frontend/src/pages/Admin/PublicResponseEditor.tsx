import { useEffect, useState, type FormEvent } from 'react';
import { Megaphone, Sparkles, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatDateTimePtBr } from '../../lib/dates';
import { suggestedPublicResponse } from '../../lib/reports';
import type { ReportCategory, ReportTreatment } from '../../types';

const MAX_RESPONSE = 600;
// mesmo limite do backend e do check no SQL (sql/033)
const MAX_SUMMARY = 300;

type PublicFields = Pick<
  ReportTreatment,
  'publicResponse' | 'publicResponseAt' | 'publicSummary' | 'onMural'
>;

interface Props {
  evaluationId: string;
  treatment: ReportTreatment;
  // categoria escolhida na ficha (mesmo antes de salvar): escolhe o texto sugerido
  category?: ReportCategory | null;
  // texto original da denúncia: só serve de ponto de partida para o resumo
  // público ("Usar o texto do relato"); nunca é publicado sozinho
  comment?: string | null;
  // rascunho que ainda não foi salvo (a conclusão da denúncia gravou a
  // situação, mas a resposta falhou): abre no campo, pronto para salvar
  initialText?: string;
  onSaved: (fields: PublicFields) => void;
  // avisa a ficha que há texto não salvo (para não perder ao fechar)
  onDirtyChange?: (dirty: boolean) => void;
}

// RF08 — o que quem denunciou lê ao consultar pelo código, e (resolvida) o
// que vai para o mural "você falou, nós fizemos" no app. Separado da
// anotação interna: aqui é texto público, sem nomes nem detalhes internos.
// O mural mostra a resposta junto com "o que foi relatado": um resumo
// público que o painel escreve ou revisa — o texto original não sai sozinho,
// porque pode citar nome, horário ou a descrição de alguém.
export function PublicResponseEditor({
  evaluationId,
  treatment,
  category,
  comment,
  initialText,
  onSaved,
  onDirtyChange,
}: Props) {
  const [text, setText] = useState(initialText ?? treatment.publicResponse ?? '');
  const [summary, setSummary] = useState(treatment.publicSummary ?? '');
  const [mural, setMural] = useState(treatment.onMural === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const resolved = treatment.status === 'resolvida';
  const hasText = text.trim() !== '';
  const original = comment?.trim() ?? '';
  const dirty =
    text.trim() !== (treatment.publicResponse ?? '') ||
    summary.trim() !== (treatment.publicSummary ?? '') ||
    (resolved && mural !== (treatment.onMural === true));
  // só falta o resumo quando a publicação no mural vai mesmo ser pedida
  const missingSummary = mural && hasText && resolved && !summary.trim();

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (missingSummary) {
      setError('Escreva o que foi relatado antes de publicar no mural.');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await api.patch<PublicFields>(`/evaluations/${evaluationId}/public-response`, {
        response: text.trim() || null,
        summary: summary.trim() || null,
        // reaberta que estava no mural: mandar mural=true dava 409 no backend
        // (só resolvida vai para o mural) e a resposta não salvava
        mural: mural && hasText && resolved,
      });
      onSaved(result);
      setText(result.publicResponse ?? '');
      setMural(result.onMural === true);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a resposta.');
    } finally {
      setSaving(false);
    }
  }

  // por que o mural está desligado, quando está
  const muralHint = !resolved
    ? treatment.onMural
      ? 'Fora do mural enquanto a denúncia estiver em aberto. Ao resolver de novo, marque aqui.'
      : 'O mural é só para denúncias já resolvidas.'
    : !hasText
      ? 'Escreva a resposta para poder publicar no mural.'
      : null;

  return (
    <form className="stack--tight" onSubmit={submit}>
      <div className="field">
        <label htmlFor={`relatado-${evaluationId}`}>O que foi relatado (resumo público)</label>
        <textarea
          id={`relatado-${evaluationId}`}
          className="input"
          rows={2}
          maxLength={MAX_SUMMARY}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Ex.: Bandejas chegando molhadas e com resto de comida no almoço."
        />
        <span className="field__hint">
          Aparece no mural, acima da resposta, para quem lê saber do que se trata. Não cite nomes,
          horários nem detalhes que identifiquem alguém. {summary.length}/{MAX_SUMMARY}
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
        {!hasText && (
          <button
            type="button"
            className="link-button report-suggestion"
            onClick={() => setText(suggestedPublicResponse(category ?? treatment.category))}
          >
            <Sparkles size={14} aria-hidden="true" /> Usar texto sugerido
          </button>
        )}
      </div>

      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={mural && hasText && resolved}
          disabled={!resolved || !hasText}
          onChange={(e) => setMural(e.target.checked)}
        />
        <Megaphone size={16} aria-hidden="true" /> Publicar no mural “Você falou, nós fizemos”
      </label>
      {muralHint && <span className="muted small">{muralHint}</span>}
      {missingSummary && (
        <span className="muted small">Para publicar no mural, preencha “O que foi relatado”.</span>
      )}
      {treatment.publicResponseAt && (
        <span className="muted small">
          Última resposta em {formatDateTimePtBr(treatment.publicResponseAt)}
          {treatment.onMural && resolved ? ' · no mural' : ''}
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
