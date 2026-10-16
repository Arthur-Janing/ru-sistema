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
    <div className="auth">
      <header className="auth__head">
        <span className="brand-mark brand-mark--lg" aria-hidden="true">
          RU
        </span>
        <span className="eyebrow eyebrow--blue">RU Sistema · Painel</span>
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

// RF12 — link de redefinição que o Supabase recusou (vencido ou já usado):
// ele volta para o app com #error_code=... no lugar do token. Antes a pessoa
// caía no cardápio sem nenhuma explicação.
export function ResetLinkInvalid({ onDone }: { onDone: () => void }) {
  return (
    <div className="auth">
      <header className="auth__head">
        <span className="brand-mark brand-mark--lg" aria-hidden="true">
          RU
        </span>
        <span className="eyebrow eyebrow--blue">RU Sistema · Painel</span>
        <h1>Link expirado</h1>
        <p className="muted">Este link de redefinição de senha não vale mais.</p>
      </header>

      <div className="panel panel--accent stack">
        <p className="notice notice--error">
          <TriangleAlert size={18} />O link vale por pouco tempo e só pode ser usado uma vez — às
          vezes o próprio serviço de e-mail abre o link para checar se é seguro, e isso já conta
          como uso.
        </p>
        <p>
          Peça um novo em <strong>Esqueci minha senha</strong>, na tela de login do painel, e abra o
          link assim que ele chegar.
        </p>
        <button type="button" className="btn btn-primary btn-block" onClick={onDone}>
          Ir para o login
        </button>
      </div>
    </div>
  );
}
