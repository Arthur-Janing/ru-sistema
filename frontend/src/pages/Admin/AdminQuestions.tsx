import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, TriangleAlert, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { Question, QuestionKind, QuestionReason, YesNoValue } from '../../types';

// Perguntas, indicadores e motivos editáveis pelo painel — a metodologia
// pode mudar (contrato do RU, necessidades da CIAE) sem alterar código.
// Perguntas não são apagadas, só desativadas: as respostas antigas
// continuam nos relatórios.

// Código estável da pergunta a partir do nome do indicador ("Sobremesa" ->
// "sobremesa"). O backend exige 2 a 40 caracteres e código único: um nome
// muito curto ou já usado ganha um sufixo, em vez de falhar com um erro de
// validação que o admin não tem como corrigir pela tela.
function slug(text: string, taken: string[] = []) {
  let base = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  if (base.length < 2) base = `pergunta${base ? `_${base}` : ''}`;

  let code = base;
  for (let n = 2; taken.includes(code); n += 1) code = `${base}_${n}`;
  return code;
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

interface Props {
  questions: Question[];
  onQuestionsChange: (questions: Question[]) => void;
}

export function AdminQuestions({ questions, onQuestionsChange }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function replace(updated: Question) {
    onQuestionsChange(
      questions
        .map((q) => (q.id === updated.id ? updated : q))
        .sort((a, b) => a.position - b.position)
    );
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  // devolve true se salvou (o card só sai do modo de edição nesse caso)
  async function patch(id: string, changes: object): Promise<boolean> {
    let ok = false;
    await run(async () => {
      replace(await api.patch<Question>(`/questions/${id}`, changes));
      ok = true;
    }, 'Não foi possível salvar a pergunta.');
    return ok;
  }

  // troca a posição com a vizinha; se as posições forem iguais, renumera
  function move(index: number, direction: -1 | 1) {
    const a = questions[index];
    const b = questions[index + direction];
    if (!a || !b) return;
    const [posA, posB] =
      a.position === b.position
        ? [(index + direction + 1) * 10, (index + 1) * 10]
        : [b.position, a.position];

    return run(async () => {
      const [updatedA, updatedB] = await Promise.all([
        api.patch<Question>(`/questions/${a.id}`, { position: posA }),
        api.patch<Question>(`/questions/${b.id}`, { position: posB }),
      ]);
      onQuestionsChange(
        questions
          .map((q) => (q.id === a.id ? updatedA : q.id === b.id ? updatedB : q))
          .sort((x, y) => x.position - y.position)
      );
    }, 'Não foi possível reordenar.');
  }

  return (
    <div className="stack">
      <SettingsPanel />

      <div className="row row--between row--wrap">
        <h2>Perguntas da avaliação</h2>
      </div>
      <p className="muted small">
        A ordem aqui é a ordem no formulário. Perguntas desativadas somem do formulário, mas as
        respostas antigas continuam no histórico e nos relatórios. Para mudar o sentido de uma
        pergunta, crie outra e desative a antiga — assim o histórico não mistura coisas diferentes.
      </p>

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      <ol className="question-admin-list">
        {questions.map((q, index) => (
          <QuestionCard
            key={q.id}
            question={q}
            busy={busy}
            isFirst={index === 0}
            isLast={index === questions.length - 1}
            onMove={(direction) => move(index, direction)}
            onPatch={(changes) => patch(q.id, changes)}
            onReasonsChange={replace}
            onError={setError}
          />
        ))}
      </ol>

      <NewQuestionForm
        nextPosition={Math.max(0, ...questions.map((q) => q.position)) + 10}
        takenCodes={questions.map((q) => q.code)}
        onCreated={(created) =>
          onQuestionsChange([...questions, created].sort((a, b) => a.position - b.position))
        }
      />
    </div>
  );
}

function SettingsPanel() {
  const [retroDays, setRetroDays] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api
      .get<{ retroDays: number }>('/questions/settings')
      .then(({ retroDays }) => {
        setRetroDays(retroDays);
        setDraft(String(retroDays));
      })
      .catch((err) =>
        setMessage({ ok: false, text: errorMessage(err, 'Não foi possível carregar.') })
      );
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMessage(null);

    const value = Number(draft);
    if (draft.trim() === '' || !Number.isInteger(value) || value < 0 || value > 30) {
      setMessage({ ok: false, text: 'Informe um número inteiro de 0 a 30.' });
      return;
    }

    try {
      const saved = await api.put<{ retroDays: number }>('/questions/settings', {
        retroDays: value,
      });
      setRetroDays(saved.retroDays);
      setMessage({ ok: true, text: 'Janela salva.' });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err, 'Não foi possível salvar.') });
    }
  }

  return (
    <form className="panel row row--wrap" style={{ alignItems: 'flex-end' }} onSubmit={save}>
      <div className="field" style={{ maxWidth: 260 }}>
        <label htmlFor="janela-retroativa">Avaliar refeições de até quantos dias atrás?</label>
        <input
          id="janela-retroativa"
          type="number"
          className="input"
          min={0}
          max={30}
          value={draft}
          disabled={retroDays === null}
          onChange={(e) => setDraft(e.target.value)}
        />
      </div>
      <button type="submit" className="btn btn-sm" disabled={retroDays === null}>
        Salvar
      </button>
      {message && (
        <span className={message.ok ? 'success-text' : 'error-text'} role="status">
          {message.text}
        </span>
      )}
    </form>
  );
}

interface CardProps {
  question: Question;
  busy: boolean;
  isFirst: boolean;
  isLast: boolean;
  onMove: (direction: -1 | 1) => void;
  onPatch: (changes: object) => Promise<boolean>;
  onReasonsChange: (question: Question) => void;
  onError: (message: string) => void;
}

function QuestionCard({
  question: q,
  busy,
  isFirst,
  isLast,
  onMove,
  onPatch,
  onReasonsChange,
  onError,
}: CardProps) {
  const [editing, setEditing] = useState(false);
  const [dimension, setDimension] = useState(q.dimension);
  const [prompt, setPrompt] = useState(q.prompt);
  const [newReason, setNewReason] = useState('');

  async function saveText(e: FormEvent) {
    e.preventDefault();
    // se a API recusar (ex.: texto vazio), continua editando com o que foi
    // digitado em vez de fechar o formulário e perder a alteração
    if (await onPatch({ dimension: dimension.trim(), prompt: prompt.trim() })) {
      setEditing(false);
    }
  }

  async function addReason(e: FormEvent) {
    e.preventDefault();
    if (!newReason.trim()) return;
    try {
      onReasonsChange(
        await api.post<Question>(`/questions/${q.id}/reasons`, { label: newReason.trim() })
      );
      setNewReason('');
    } catch (err) {
      onError(errorMessage(err, 'Não foi possível adicionar o motivo.'));
    }
  }

  // devolve true se salvou (a linha só sai do modo de edição nesse caso)
  async function patchReason(
    reasonId: string,
    changes: { active?: boolean; label?: string }
  ): Promise<boolean> {
    try {
      onReasonsChange(await api.patch<Question>(`/questions/reasons/${reasonId}`, changes));
      return true;
    } catch (err) {
      onError(errorMessage(err, 'Não foi possível alterar o motivo.'));
      return false;
    }
  }

  return (
    <li className={`panel stack--tight question-admin${q.active ? '' : ' question-admin--off'}`}>
      <div className="row row--between row--wrap" style={{ alignItems: 'flex-start' }}>
        {editing ? (
          <form className="stack--tight" style={{ flex: 1, minWidth: 240 }} onSubmit={saveText}>
            <div className="field">
              <label htmlFor={`dim-${q.id}`}>Indicador</label>
              <input
                id={`dim-${q.id}`}
                className="input"
                maxLength={60}
                value={dimension}
                onChange={(e) => setDimension(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`prompt-${q.id}`}>Pergunta</label>
              <input
                id={`prompt-${q.id}`}
                className="input"
                maxLength={200}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </div>
            <div className="row">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                Salvar
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setEditing(false)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <div style={{ flex: 1, minWidth: 200 }}>
            <span className="question-block__dimension">
              {q.dimension} · {q.kind === 'escala' ? 'Ótimo a Péssimo' : 'Sim / Não'}
              {!q.active && ' · desativada'}
            </span>
            <strong>{q.prompt}</strong>
          </div>
        )}

        <div className="row" style={{ gap: 'var(--space-1)' }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Subir "${q.dimension}"`}
            disabled={busy || isFirst}
            onClick={() => onMove(-1)}
          >
            <ArrowUp size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Descer "${q.dimension}"`}
            disabled={busy || isLast}
            onClick={() => onMove(1)}
          >
            <ArrowDown size={16} />
          </button>
          {!editing && (
            <button
              type="button"
              className="btn btn-sm"
              aria-label={`Editar "${q.dimension}"`}
              onClick={() => setEditing(true)}
            >
              <Pencil size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="row row--wrap" style={{ gap: 'var(--space-4)' }}>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={q.active}
            disabled={busy}
            onChange={(e) => onPatch({ active: e.target.checked })}
          />
          Ativa no formulário
        </label>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={q.required}
            disabled={busy}
            onChange={(e) => onPatch({ required: e.target.checked })}
          />
          Obrigatória
        </label>
        {q.kind === 'sim_nao' && (
          <label className="checkbox-field">
            Resposta que indica problema:
            <select
              className="input"
              style={{ width: 'auto', padding: '0.2rem 0.4rem' }}
              value={q.negative_answer ?? 'nao'}
              disabled={busy}
              onChange={(e) => onPatch({ negativeAnswer: e.target.value as YesNoValue })}
            >
              <option value="nao">Não</option>
              <option value="sim">Sim</option>
            </select>
          </label>
        )}
      </div>

      <details>
        <summary>
          Motivos de resposta negativa ({q.reasons.filter((r) => r.active).length} ativos)
        </summary>
        <ul className="stack--tight" style={{ listStyle: 'none', padding: 0, margin: '0.5rem 0' }}>
          {q.reasons.map((reason) => (
            <ReasonRow key={reason.id} reason={reason} onPatch={patchReason} />
          ))}
        </ul>
        <form className="row" onSubmit={addReason}>
          <label htmlFor={`novo-motivo-${q.id}`} className="visually-hidden">
            Novo motivo para {q.dimension}
          </label>
          <input
            id={`novo-motivo-${q.id}`}
            className="input"
            maxLength={80}
            placeholder="Novo motivo"
            value={newReason}
            onChange={(e) => setNewReason(e.target.value)}
          />
          <button type="submit" className="btn btn-sm">
            <Plus size={16} /> Adicionar
          </button>
        </form>
      </details>
    </li>
  );
}

// Um motivo da lista: ativa/desativa pela caixa e, pelo lápis, edita o texto
// no lugar (as respostas antigas continuam apontando para o mesmo motivo —
// só o rótulo muda, então serve para corrigir um erro de digitação ou
// deixar o texto mais claro, não para trocar o sentido).
function ReasonRow({
  reason,
  onPatch,
}: {
  reason: QuestionReason;
  onPatch: (reasonId: string, changes: { active?: boolean; label?: string }) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(reason.label);
  const [saving, setSaving] = useState(false);

  function startEditing() {
    setLabel(reason.label);
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;
    if (trimmed === reason.label) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onPatch(reason.id, { label: trimmed });
    setSaving(false);
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <li>
        <form className="row" onSubmit={save}>
          <label htmlFor={`motivo-${reason.id}`} className="visually-hidden">
            Texto do motivo
          </label>
          <input
            id={`motivo-${reason.id}`}
            className="input"
            maxLength={80}
            value={label}
            autoFocus
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
            }}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            aria-label={`Salvar motivo "${reason.label}"`}
            disabled={saving}
          >
            <Check size={16} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Cancelar edição do motivo"
            onClick={() => setEditing(false)}
          >
            <X size={16} />
          </button>
        </form>
      </li>
    );
  }

  return (
    <li className="row row--between">
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={reason.active}
          onChange={(e) => onPatch(reason.id, { active: e.target.checked })}
        />
        <span style={reason.active ? undefined : { textDecoration: 'line-through' }}>
          {reason.label}
        </span>
      </label>
      <button
        type="button"
        className="btn btn-sm"
        aria-label={`Editar motivo "${reason.label}"`}
        onClick={startEditing}
      >
        <Pencil size={14} />
      </button>
    </li>
  );
}

function NewQuestionForm({
  nextPosition,
  takenCodes,
  onCreated,
}: {
  nextPosition: number;
  takenCodes: string[];
  onCreated: (question: Question) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dimension, setDimension] = useState('');
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<QuestionKind>('escala');
  const [required, setRequired] = useState(false);
  const [reasons, setReasons] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const created = await api.post<Question>('/questions', {
        code: slug(dimension, takenCodes),
        dimension: dimension.trim(),
        prompt: prompt.trim(),
        kind,
        negativeAnswer: kind === 'sim_nao' ? 'nao' : undefined,
        required,
        position: nextPosition,
        reasons: reasons
          .split('\n')
          .map((r) => r.trim())
          .filter(Boolean),
      });
      onCreated(created);
      setDimension('');
      setPrompt('');
      setReasons('');
      setRequired(false);
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível criar a pergunta.'));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <Plus size={16} /> Nova pergunta
      </button>
    );
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h3>Nova pergunta</h3>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="nova-dimensao">Indicador (nome curto)</label>
          <input
            id="nova-dimensao"
            className="input"
            maxLength={60}
            required
            value={dimension}
            onChange={(e) => setDimension(e.target.value)}
            placeholder="Ex.: Sobremesa"
          />
        </div>
        <div className="field">
          <label htmlFor="novo-tipo">Tipo de resposta</label>
          <select
            id="novo-tipo"
            className="input"
            value={kind}
            onChange={(e) => setKind(e.target.value as QuestionKind)}
          >
            <option value="escala">Ótimo | Bom | Regular | Ruim | Péssimo</option>
            <option value="sim_nao">Sim | Não (“Não” indica problema)</option>
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="nova-pergunta">Pergunta</label>
        <input
          id="nova-pergunta"
          className="input"
          maxLength={200}
          required
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ex.: Como estava a sobremesa?"
        />
      </div>
      <div className="field">
        <label htmlFor="novos-motivos">Motivos de resposta negativa (um por linha)</label>
        <textarea
          id="novos-motivos"
          className="input"
          rows={4}
          value={reasons}
          onChange={(e) => setReasons(e.target.value)}
          placeholder={'Temperatura inadequada\nSabor inadequado\nOutro'}
        />
      </div>
      <label className="checkbox-field">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        Obrigatória
      </label>
      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Criando…' : 'Criar pergunta'}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
