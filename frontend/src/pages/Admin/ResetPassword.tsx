import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';

interface ResetPasswordProps {
  accessToken: string;
  // recovery = "esqueci minha senha"; invite = convite de um admin (conta nova)
  mode?: 'recovery' | 'invite';
  onDone: () => void;
}

const TEXTS = {
  recovery: {
    title: 'Nova senha',
    lead: 'Escolha uma nova senha para sua conta.',
    field: 'Nova senha',
    confirm: 'Confirmar nova senha',
    submit: 'Salvar nova senha',
    done: 'Senha redefinida com sucesso.',
  },
  invite: {
    title: 'Criar sua senha',
    lead: 'Você recebeu um convite para o painel do RU. Defina a senha da sua conta.',
    field: 'Senha',
    confirm: 'Confirmar senha',
    submit: 'Criar senha',
    done: 'Senha criada. Agora é só entrar com seu e-mail e essa senha.',
  },
} as const;

// RF12 — define a senha a partir do link recebido por e-mail (redefinição ou
// convite). O App detecta o access_token na URL (ver App.tsx) e renderiza
// esta tela no lugar da navegação normal, sem que o frontend precise falar
// com o Supabase diretamente: o token só é repassado para
// POST /auth/reset-password.
export function ResetPassword({ accessToken, mode = 'recovery', onDone }: ResetPasswordProps) {
  const text = TEXTS[mode];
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
          : 'Não foi possível salvar a senha. Peça um novo link.'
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
        <h1>{text.title}</h1>
        <p className="muted">{text.lead}</p>
      </header>

      {done ? (
        <div className="panel panel--accent stack" style={{ textAlign: 'center' }}>
          <p className="notice notice--success">
            <CheckCircle2 size={18} />
            {text.done}
          </p>
          <button type="button" className="btn btn-primary btn-block" onClick={onDone}>
            Ir para o login
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="panel panel--accent stack">
          <div className="field">
            <label htmlFor="reset-password">{text.field}</label>
            <input
              id="reset-password"
              type="password"
              className="input"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              aria-describedby="reset-password-hint"
            />
            <span id="reset-password-hint" className="field__hint">
              Pelo menos 8 caracteres.
            </span>
          </div>

          <div className="field">
            <label htmlFor="reset-password-confirm">{text.confirm}</label>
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
            <KeyRound size={16} /> {submitting ? 'Salvando…' : text.submit}
          </button>
        </form>
      )}
    </div>
  );
}

// RF12 — link de redefinição ou de convite que o Supabase recusou (vencido ou
// já usado): ele volta para o app com #error_code=... no lugar do token, sem
// dizer qual dos dois era. Antes a pessoa caía no cardápio sem explicação.
export function ResetLinkInvalid({ onDone }: { onDone: () => void }) {
  return (
    <div className="auth">
      <header className="auth__head">
        <span className="brand-mark brand-mark--lg" aria-hidden="true">
          RU
        </span>
        <span className="eyebrow eyebrow--blue">RU Sistema · Painel</span>
        <h1>Link expirado</h1>
        <p className="muted">Este link do e-mail não vale mais.</p>
      </header>

      <div className="panel panel--accent stack">
        <p className="notice notice--error">
          <TriangleAlert size={18} />O link vale por pouco tempo e só pode ser usado uma vez — às
          vezes o próprio serviço de e-mail abre o link para checar se é seguro, e isso já conta
          como uso.
        </p>
        <p>
          Peça um link novo em <strong>Esqueci minha senha</strong>, na tela de login do painel, com
          o seu e-mail — serve tanto para trocar a senha quanto para terminar de ativar um convite.
          Abra o link novo assim que ele chegar.
        </p>
        <button type="button" className="btn btn-primary btn-block" onClick={onDone}>
          Ir para o login
        </button>
      </div>
    </div>
  );
}
