import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, TriangleAlert, X } from 'lucide-react';
import { Switch } from '../../components/Switch';
import { api, ApiError } from '../../lib/api';
import type { Question, QuestionIndicator } from '../../types';

// RF05 — a lista de indicadores de onde cada pergunta escolhe o seu (sql/028).
// Não se apaga: desativado some da lista de escolha, mas as perguntas que já
// o usam continuam com ele. Renomear renomeia as perguntas (o banco copia o
// nome); o código da pergunta não muda, então o histórico continua ligado.

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

interface Props {
  indicators: QuestionIndicator[] | null;
  questions: Question[];
  onChange: (indicators: QuestionIndicator[]) => void;
  // renomeado: as perguntas que usam o indicador passam a mostrar o nome novo
  onRenamed: (indicator: QuestionIndicator) => void;
}

export function AdminIndicators({ indicators, questions, onChange, onRenamed }: Props) {
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function patch(
    indicator: QuestionIndicator,
    changes: { name?: string; active?: boolean }
  ): Promise<boolean> {
    setBusy(indicator.id);
    setError(null);
    try {
      const updated = await api.patch<QuestionIndicator>(
        `/questions/indicators/${indicator.id}`,
        changes
      );
      onChange((indicators ?? []).map((i) => (i.id === updated.id ? updated : i)));
      if (updated.name !== indicator.name) onRenamed(updated);
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível salvar o indicador.'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy('novo');
    setError(null);
    try {
      const created = await api.post<QuestionIndicator>('/questions/indicators', {
        name: newName.trim(),
      });
      onChange([...(indicators ?? []), created]);
      setNewName('');
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível criar o indicador.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="indicadores-editor-titulo">
      <div className="panel-head">
        <h2 id="indicadores-editor-titulo">Indicadores</h2>
        <span className="muted small">a lista de onde cada pergunta escolhe o seu</span>
      </div>
      <p className="muted small">
        Renomear muda o nome em todas as perguntas que usam o indicador, inclusive no Dashboard e no
        histórico. Desativado some da lista de escolha; as perguntas que já o usam continuam com
        ele.
      </p>

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {!indicators ? (
        !error && <div className="skeleton" style={{ height: 120 }} aria-busy="true" />
      ) : (
        <ul className="list-plain">
          {indicators.map((indicator) => (
            <IndicatorRow
              key={indicator.id}
              indicator={indicator}
              usage={questions.filter((q) => q.indicator_id === indicator.id).length}
              busy={busy === indicator.id}
              onPatch={(changes) => patch(indicator, changes)}
            />
          ))}
        </ul>
      )}

      <form className="row row--wrap" onSubmit={create}>
        <label className="visually-hidden" htmlFor="indicador-novo">
          Nome do novo indicador
        </label>
        <input
          id="indicador-novo"
          className="input"
          maxLength={60}
          placeholder="Novo indicador (ex.: Sobremesa)"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-sm btn-primary"
          disabled={busy === 'novo' || !newName.trim()}
        >
          <Plus size={16} /> Criar indicador
        </button>
      </form>
    </section>
  );
}

function IndicatorRow({
  indicator,
  usage,
  busy,
  onPatch,
}: {
  indicator: QuestionIndicator;
  usage: number;
  busy: boolean;
  onPatch: (changes: { name?: string; active?: boolean }) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(indicator.name);

  function startEditing() {
    setName(indicator.name);
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (trimmed === indicator.name) {
      setEditing(false);
      return;
    }
    if (await onPatch({ name: trimmed })) setEditing(false);
  }

  const usageText =
    usage === 0 ? 'nenhuma pergunta' : usage === 1 ? '1 pergunta' : `${usage} perguntas`;

  return (
    <li className="row row--between row--wrap">
      {editing ? (
        <form className="row" onSubmit={save}>
          <label htmlFor={`indicador-${indicator.id}`} className="visually-hidden">
            Nome do indicador
          </label>
          <input
            id={`indicador-${indicator.id}`}
            className="input"
            maxLength={60}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
            }}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            aria-label={`Salvar indicador "${indicator.name}"`}
            disabled={busy}
          >
            <Check size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Cancelar edição do indicador"
            onClick={() => setEditing(false)}
          >
            <X size={16} />
          </button>
        </form>
      ) : (
        <span>
          <strong className={indicator.active ? undefined : 'muted'}>{indicator.name}</strong>{' '}
          <span className="muted small">· {usageText}</span>
        </span>
      )}

      <div className="row" style={{ gap: 'var(--space-2)' }}>
        {!editing && (
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Renomear indicador "${indicator.name}"`}
            onClick={startEditing}
          >
            <Pencil size={14} />
          </button>
        )}
        <Switch
          id={`indicador-ativo-${indicator.id}`}
          compact
          checked={indicator.active}
          disabled={busy}
          onChange={(e) => onPatch({ active: e.target.checked })}
          label="Ativo"
          aria-label={`Indicador ${indicator.name} ativo`}
        />
      </div>
    </li>
  );
}
