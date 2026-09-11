import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';

interface ResetPasswordProps {
  accessToken: string;
  onDone: () => void;
}

// RF12 — troca de senha a partir do link recebido por e-mail. O App detecta
// o access_token de recuperação na URL (ver App.tsx) e renderiza esta tela
// no lugar da navegação normal, sem que o frontend precise falar com o
// Supabase diretamente: o token só é repassado para POST /auth/reset-password.
export function ResetPassword({ accessToken, onDone }: ResetPasswordProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('A senha precisa ter pelo menos 8 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post(
        '/auth/reset-password',
        { accessToken, newPassword: password },
        { auth: false }
      );
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível redefinir a senha. Peça um novo link.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page" style={{ maxWidth: 380, minHeight: '60vh', justifyContent: 'center' }}>
      <header className="page-head" style={{ textAlign: 'center' }}>
        <span
          className="brand-mark"
          style={{
            margin: '0 auto var(--space-3)',
            width: '3rem',
            height: '3rem',
            fontSize: '1.1rem',
          }}
          aria-hidden="true"
        >
          RU
        </span>
        <h1>Nova senha</h1>
        <p className="muted">Escolha uma nova senha para sua conta.</p>
      </header>

      {done ? (
        <div className="panel panel--accent stack" style={{ textAlign: 'center' }}>
          <p className="notice notice--success">
            <CheckCircle2 size={18} />
            Senha redefinida com sucesso.
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={onDone}>
            Ir para o login
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="panel panel--accent stack">
          <div className="field">
            <label htmlFor="reset-password">Nova senha</label>
            <input
              id="reset-password"
              type="password"
              className="input"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>

          <div className="field">
            <label htmlFor="reset-password-confirm">Confirmar nova senha</label>
            <input
              id="reset-password-confirm"
              type="password"
              className="input"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>

          {error && (
            <p className="notice notice--error">
              <TriangleAlert size={18} />
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            <KeyRound size={16} /> {submitting ? 'Salvando…' : 'Salvar nova senha'}
          </button>
        </form>
      )}
    </div>
  );
}
