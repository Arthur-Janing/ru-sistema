import { useState, type FormEvent } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { api, ApiError } from '../../lib/api';

const MIN_LENGTH = 8;

interface Props {
  open: boolean;
  onClose: () => void;
}

// RF12 — troca de senha dentro do painel (POST /auth/change-password). Antes
// só dava pelo fluxo "esqueci minha senha" por e-mail. A senha atual é
// exigida pelo backend; aqui só validamos o óbvio antes de mandar.
export function ChangePasswordDialog({ open, onClose }: Props) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);

  function reset() {
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
    setDone(false);
  }

  function close() {
    // Esc/clique fora durante o envio: o resultado chegaria com o diálogo
    // fechado (e a próxima abertura já viria "Senha alterada" ou com erro)
    if (saving) return;
    reset();
    onClose();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (next.length < MIN_LENGTH) {
      setError(`A nova senha deve ter pelo menos ${MIN_LENGTH} caracteres.`);
      return;
    }
    if (next !== confirm) {
      setError('A confirmação não confere com a nova senha.');
      return;
    }
    if (next === current) {
      setError('A nova senha deve ser diferente da atual.');
      return;
    }

    setSaving(true);
    try {
      await api.post('/auth/change-password', { currentPassword: current, newPassword: next });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível alterar a senha.');
    } finally {
      setSaving(false);
    }
  }

  const formId = 'change-password-form';

  return (
    <Dialog
      open={open}
      title="Trocar senha"
      onClose={close}
      actions={
        done ? (
          <button type="button" className="btn btn-primary" onClick={close}>
            Fechar
          </button>
        ) : (
          <>
            <button type="button" className="btn" onClick={close} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" form={formId} className="btn btn-primary" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar nova senha'}
            </button>
          </>
        )
      }
    >
      {done ? (
        <p className="notice notice--success">Senha alterada com sucesso.</p>
      ) : (
        <form id={formId} className="stack--tight stack" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="cp-current">Senha atual</label>
            <input
              id="cp-current"
              type="password"
              className="input"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="cp-next">Nova senha</label>
            <input
              id="cp-next"
              type="password"
              className="input"
              autoComplete="new-password"
              minLength={MIN_LENGTH}
              required
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <span className="field__hint">Pelo menos {MIN_LENGTH} caracteres.</span>
          </div>
          <div className="field">
            <label htmlFor="cp-confirm">Confirmar nova senha</label>
            <input
              id="cp-confirm"
              type="password"
              className="input"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>

          {error && (
            <p className="notice notice--error">
              <TriangleAlert size={18} />
              {error}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}
