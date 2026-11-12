import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import { ConfirmDialog } from '../../components/Dialog';
import { api, ApiError } from '../../lib/api';
import { formatScore } from '../../lib/evaluation';
import type { AnswerOption, AnswerType, Question } from '../../types';

// RF05/RF12 — tipos de resposta (escalas) editáveis pelo painel. Cada tipo
// é um conjunto de opções com pontuação (para as médias) e a marcação
// "indica problema" (abre os motivos e conta como negativa). As perguntas
// apontam para um tipo; trocar o tipo de uma pergunta não apaga o
// histórico, porque cada resposta guarda a opção que valia na hora.

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

// Linha de opção em edição (rascunho local até salvar).
interface OptionDraft {
  key: string;
  id?: string;
  label: string;
  score: string;
  negative: boolean;
  active: boolean;
}

let draftSeq = 0;
function newDraft(partial: Partial<OptionDraft> = {}): OptionDraft {
  draftSeq += 1;
  return {
    key: `novo-${draftSeq}`,
    label: '',
    score: '',
    negative: false,
    active: true,
    ...partial,
  };
}

function toDrafts(type: AnswerType): OptionDraft[] {
  return type.options.map((o) => ({
    key: o.id,
    id: o.id,
    label: o.label,
    score: formatScore(o.score),
    negative: o.negative,
    active: o.active,
  }));
}

function parseScore(raw: string): number | null {
  const value = Number(raw.replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(value) ? value : null;
}

// Valida o rascunho das opções; devolve a mensagem de erro ou null.
function validateDrafts(drafts: OptionDraft[]): string | null {
  if (drafts.length < MIN_OPTIONS) return `Um tipo precisa de pelo menos ${MIN_OPTIONS} opções.`;
  if (drafts.length > MAX_OPTIONS) return `Um tipo tem no máximo ${MAX_OPTIONS} opções.`;
  const labels = new Set<string>();
  for (const d of drafts) {
    const label = d.label.trim();
    if (!label) return 'Toda opção precisa de um texto.';
    if (parseScore(d.score) === null) return `Informe a pontuação de "${label}" (um número).`;
    const key = label.toLocaleLowerCase('pt-BR');
    if (labels.has(key)) return `Opção repetida: "${label}".`;
    labels.add(key);
  }
  // com menos de 2 ativas a pergunta aparece no formulário com uma opção só
  // (ou nenhuma, e uma pergunta obrigatória trava o envio) — o backend recusa
  if (drafts.filter((d) => d.active).length < MIN_OPTIONS) {
    return `Deixe pelo menos ${MIN_OPTIONS} opções ativas.`;
  }
  return null;
}

// O que mudou numa opção que já existe (texto, pontuação, indica problema, ativa).
function optionChanges(current: AnswerOption | undefined, draft: OptionDraft) {
  const score = parseScore(draft.score) as number;
  const label = draft.label.trim();
  const changes: { label?: string; score?: number; negative?: boolean; active?: boolean } = {};
  if (!current || current.label !== label) changes.label = label;
  if (!current || current.score !== score) changes.score = score;
  if (!current || current.negative !== draft.negative) changes.negative = draft.negative;
  if (!current || current.active !== draft.active) changes.active = draft.active;
  return changes;
}

interface Props {
  answerTypes: AnswerType[];
  questions: Question[];
  onChange: (types: AnswerType[]) => void;
  // as perguntas embutem o tipo: depois de alterar um, recarregá-las
  onTypesChanged: () => void;
}

export function AdminAnswerTypes({ answerTypes, questions, onChange, onTypesChanged }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AnswerType | null>(null);
  const [busy, setBusy] = useState(false);

  const usage = new Map<string, number>();
  for (const q of questions) usage.set(q.answer_type_id, (usage.get(q.answer_type_id) ?? 0) + 1);

  function replace(updated: AnswerType) {
    onChange(answerTypes.map((t) => (t.id === updated.id ? updated : t)));
    onTypesChanged();
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/answer-types/${deleting.id}`);
      onChange(answerTypes.filter((t) => t.id !== deleting.id));
      setDeleting(null);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível apagar o tipo de resposta.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack" aria-labelledby="tipos-resposta-titulo">
      <h2 id="tipos-resposta-titulo">Tipos de resposta</h2>
      <p className="muted small">
        Cada pergunta usa um tipo de resposta: o conjunto de opções que a pessoa vê (Ótimo a
        Péssimo, Sim/Não, Nota de 1 a 5…). A pontuação de cada opção entra nas médias do dashboard;
        a opção marcada como “indica problema” abre a lista de motivos e conta como resposta
        negativa. Você pode criar tipos novos e ajustar os existentes — opções que já receberam
        respostas não são apagadas, só desativadas.
      </p>

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      <ul className="answer-type-list">
        {answerTypes.map((type) => (
          <TypeCard
            key={type.id}
            type={type}
            usedBy={usage.get(type.id) ?? 0}
            onSaved={replace}
            onDelete={() => setDeleting(type)}
            onError={setError}
          />
        ))}
      </ul>

      <NewTypeForm onCreated={(created) => onChange([...answerTypes, created])} />

      <ConfirmDialog
        open={deleting !== null}
        title="Apagar tipo de resposta?"
        confirmLabel="Apagar"
        danger
        busy={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      >
        {deleting && (
          <p>
            O tipo <strong>{deleting.name}</strong> será apagado. Isso só é possível porque nenhuma
            pergunta o usa.
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}

function OptionChips({ type }: { type: AnswerType }) {
  return (
    <div className="row row--wrap" style={{ gap: 'var(--space-2)' }}>
      {type.options.map((o) => (
        <span
          key={o.id}
          className={`chip${o.negative ? ' chip--negative' : ''}`}
          style={o.active ? undefined : { textDecoration: 'line-through', opacity: 0.6 }}
          title={o.negative ? 'Indica problema (abre os motivos)' : undefined}
        >
          {o.label} <span className="muted">({formatScore(o.score)})</span>
        </span>
      ))}
    </div>
  );
}

function TypeCard({
  type,
  usedBy,
  onSaved,
  onDelete,
  onError,
}: {
  type: AnswerType;
  usedBy: number;
  onSaved: (type: AnswerType) => void;
  onDelete: () => void;
  onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(type.name);
  const [drafts, setDrafts] = useState<OptionDraft[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function startEditing() {
    setName(type.name);
    setDrafts(toDrafts(type));
    setRemoved([]);
    setFormError(null);
    setEditing(true);
  }

  function updateDraft(key: string, changes: Partial<OptionDraft>) {
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...changes } : d)));
  }

  function removeDraft(draft: OptionDraft) {
    setDrafts((list) => list.filter((d) => d.key !== draft.key));
    if (draft.id) setRemoved((list) => [...list, draft.id as string]);
  }

  // Salva as diferenças em relação ao tipo atual — nome, opções alteradas,
  // novas e removidas —, cada uma na sua rota; o resultado da última chamada
  // é o tipo completo. O servidor confere as regras a cada chamada (de 2 a 10
  // opções, pelo menos 2 ativas), então a ordem importa: antes, as exclusões
  // iam primeiro e trocar uma opção de um Sim/Não (excluir uma, incluir
  // outra) era recusado, mesmo com o resultado final válido. Agora: primeiro
  // o que não mexe nas contagens, depois inclusões e exclusões intercaladas e,
  // por último, as desativações.
  async function save(e: FormEvent) {
    e.preventDefault();
    const validation = validateDrafts(drafts);
    if (validation) {
      setFormError(validation);
      return;
    }
    setFormError(null);
    setSaving(true);

    let latest = type;
    // o que já foi feito, para "Salvar" de novo depois de uma falha no meio
    // não recriar (duplicar) nem tentar excluir de novo
    const createdIds = new Map<string, string>();
    const removedIds = new Set<string>();
    try {
      const trimmedName = name.trim();
      if (trimmedName && trimmedName !== type.name) {
        latest = await api.patch<AnswerType>(`/answer-types/${type.id}`, { name: trimmedName });
      }

      const deactivations: { id: string; changes: ReturnType<typeof optionChanges> }[] = [];
      for (const draft of drafts) {
        if (!draft.id) continue;
        const changes = optionChanges(
          type.options.find((o) => o.id === draft.id),
          draft
        );
        if (Object.keys(changes).length === 0) continue;
        if (changes.active === false) {
          deactivations.push({ id: draft.id, changes });
          continue;
        }
        latest = await api.patch<AnswerType>(`/answer-types/options/${draft.id}`, changes);
      }

      let total = latest.options.length;
      let active = latest.options.filter((o) => o.active).length;
      const toRemove = removed
        .map((id) => ({ id, active: latest.options.find((o) => o.id === id)?.active ?? true }))
        // inativas primeiro: tirá-las não mexe no mínimo de ativas
        .sort((a, b) => Number(a.active) - Number(b.active));
      const toAdd = drafts.filter((d) => !d.id);

      while (toRemove.length > 0 || toAdd.length > 0) {
        const next = toRemove[0];
        const removeFirst =
          next !== undefined &&
          total > MIN_OPTIONS &&
          (!next.active || ((toAdd.length === 0 || total >= MAX_OPTIONS) && active > MIN_OPTIONS));

        if (!removeFirst && toAdd.length > 0) {
          const draft = toAdd.shift() as OptionDraft;
          const before = new Set(latest.options.map((o) => o.id));
          latest = await api.post<AnswerType>(`/answer-types/${type.id}/options`, {
            label: draft.label.trim(),
            score: parseScore(draft.score),
            negative: draft.negative,
          });
          const created = latest.options.find((o) => !before.has(o.id));
          if (created) createdIds.set(draft.key, created.id);
          total += 1;
          active += 1;
        } else {
          const option = toRemove.shift() as { id: string; active: boolean };
          latest = await api.delete<AnswerType>(`/answer-types/options/${option.id}`);
          removedIds.add(option.id);
          total -= 1;
          if (option.active) active -= 1;
        }
      }

      for (const { id, changes } of deactivations) {
        latest = await api.patch<AnswerType>(`/answer-types/options/${id}`, changes);
      }

      onSaved(latest);
      setEditing(false);
    } catch (err) {
      // o que já foi salvo fica; o erro aparece e a edição continua aberta,
      // com o rascunho apontando para o que já existe no servidor
      if (latest !== type) onSaved(latest);
      setRemoved((list) => list.filter((id) => !removedIds.has(id)));
      setDrafts((list) =>
        list.map((d) => (createdIds.has(d.key) ? { ...d, id: createdIds.get(d.key) } : d))
      );
      setFormError(errorMessage(err, 'Não foi possível salvar o tipo de resposta.'));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <li className="panel">
        <form className="stack--tight" onSubmit={save}>
          <div className="field">
            <label htmlFor={`tipo-nome-${type.id}`}>Nome do tipo</label>
            <input
              id={`tipo-nome-${type.id}`}
              className="input"
              maxLength={60}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <OptionEditor
            idPrefix={`tipo-${type.id}`}
            drafts={drafts}
            onUpdate={updateDraft}
            onRemove={removeDraft}
            onAdd={() => setDrafts((list) => [...list, newDraft()])}
          />
          {formError && (
            <p className="notice notice--error" role="alert">
              <TriangleAlert size={18} />
              {formError}
            </p>
          )}
          <div className="row">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setEditing(false)}>
              Cancelar
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="panel stack--tight">
      <div className="row row--between row--wrap" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <strong>{type.name}</strong>
          <p className="muted small" style={{ margin: 0 }}>
            {usedBy === 0
              ? 'Nenhuma pergunta usa este tipo'
              : usedBy === 1
                ? 'Usado por 1 pergunta'
                : `Usado por ${usedBy} perguntas`}
          </p>
        </div>
        <div className="row" style={{ gap: 'var(--space-1)' }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Editar tipo "${type.name}"`}
            onClick={startEditing}
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Apagar tipo "${type.name}"`}
            disabled={usedBy > 0}
            title={
              usedBy > 0 ? 'Troque o tipo das perguntas que o usam antes de apagar' : undefined
            }
            onClick={() => (usedBy > 0 ? onError('Este tipo está em uso.') : onDelete())}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      <OptionChips type={type} />
    </li>
  );
}

// Lista de opções em edição: texto, pontuação, indica problema, ativa.
function OptionEditor({
  idPrefix,
  drafts,
  onUpdate,
  onRemove,
  onAdd,
}: {
  idPrefix: string;
  drafts: OptionDraft[];
  onUpdate: (key: string, changes: Partial<OptionDraft>) => void;
  onRemove: (draft: OptionDraft) => void;
  onAdd: () => void;
}) {
  return (
    <fieldset className="stack--tight" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="small muted">
        Opções, na ordem em que aparecem no formulário. Pontuação: a nota da opção nas médias (ex.:
        5 a 1, ou 1 e 0 em Sim/Não).
      </legend>
      {drafts.map((d, index) => (
        <div key={d.key} className="option-row">
          <div>
            <label htmlFor={`${idPrefix}-op-${d.key}`} className="visually-hidden">
              Texto da opção {index + 1}
            </label>
            <input
              id={`${idPrefix}-op-${d.key}`}
              className="input"
              maxLength={40}
              placeholder="Texto da opção"
              value={d.label}
              onChange={(e) => onUpdate(d.key, { label: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-score-${d.key}`} className="visually-hidden">
              Pontuação da opção {index + 1}
            </label>
            <input
              id={`${idPrefix}-score-${d.key}`}
              className="input"
              type="number"
              inputMode="decimal"
              step="0.5"
              placeholder="Pontos"
              value={d.score}
              onChange={(e) => onUpdate(d.key, { score: e.target.value })}
            />
          </div>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={d.negative}
              onChange={(e) => onUpdate(d.key, { negative: e.target.checked })}
            />
            Indica problema
          </label>
          {/* opção nova nasce ativa (o backend não cria opção desativada) —
              desativar é para a que já existe; a caixa fica travada em vez
              de sumir, para a linha não desalinhar das outras */}
          <label
            className="checkbox-field"
            title={d.id ? undefined : 'Opção nova nasce ativa; desative depois de salvar'}
          >
            <input
              type="checkbox"
              checked={d.id ? d.active : true}
              disabled={!d.id}
              onChange={(e) => onUpdate(d.key, { active: e.target.checked })}
            />
            Ativa
          </label>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Remover opção ${d.label || index + 1}`}
            onClick={() => onRemove(d)}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={drafts.length >= MAX_OPTIONS}
          onClick={onAdd}
        >
          <Plus size={16} /> Adicionar opção
        </button>
      </div>
    </fieldset>
  );
}

function NewTypeForm({ onCreated }: { onCreated: (type: AnswerType) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<OptionDraft[]>(() => [newDraft(), newDraft()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function reset() {
    setName('');
    setDrafts([newDraft(), newDraft()]);
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const validation = validateDrafts(drafts);
    if (validation) {
      setError(validation);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const created = await api.post<AnswerType>('/answer-types', {
        name: name.trim(),
        options: drafts.map((d) => ({
          label: d.label.trim(),
          score: parseScore(d.score),
          negative: d.negative,
        })),
      });
      onCreated(created);
      reset();
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível criar o tipo de resposta.'));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <Plus size={16} /> Novo tipo de resposta
      </button>
    );
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h3>Novo tipo de resposta</h3>
      <div className="field">
        <label htmlFor="novo-tipo-nome">Nome</label>
        <input
          id="novo-tipo-nome"
          className="input"
          maxLength={60}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Temperatura da comida"
        />
      </div>
      <OptionEditor
        idPrefix="novo-tipo"
        drafts={drafts}
        onUpdate={(key, changes) =>
          setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...changes } : d)))
        }
        onRemove={(draft) => setDrafts((list) => list.filter((d) => d.key !== draft.key))}
        onAdd={() => setDrafts((list) => [...list, newDraft()])}
      />
      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Criando…' : 'Criar tipo'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
