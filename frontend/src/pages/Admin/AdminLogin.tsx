import { useState, type FormEvent } from 'react';
import { LogIn, Mail, TriangleAlert } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { api, ApiError } from '../../lib/api';
import { loginErrorMessage } from '../../lib/authErrors';

type Mode = 'login' | 'forgot';

function AuthHead({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <header className="auth__head">
      <span className="brand-mark brand-mark--lg" aria-hidden="true">
        RU
      </span>
      <span className="eyebrow eyebrow--blue">RU Sistema · Painel</span>
      <h1>{title}</h1>
      <p className="muted">{children}</p>
    </header>
  );
}

// RF12 — login real (Supabase Auth via API), sem senha fixa, e "esqueci minha
// senha" via /auth/forgot-password. Não há cadastro público: as contas são
// criadas por convite de um admin, na aba Usuários (POST /auth/users/invite),
// e a pessoa define a senha pelo link que chega no e-mail. Assim o e-mail de
// cada conta fica comprovado e ninguém de fora consegue criar conta no painel.
export function AdminLogin() {
  const { login, error: authError } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // começa com o aviso do AuthProvider, se houver (ex.: "Sua sessão expirou")
  const [error, setError] = useState<string | null>(authError ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setForgotSent(false);
    setPassword('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(loginErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.post('/auth/forgot-password', { email }, { auth: false });
      setForgotSent(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível enviar o e-mail de redefinição.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (mode === 'forgot') {
    return (
      <div className="auth">
        <AuthHead title="Redefinir senha">
          Informe seu e-mail de cadastro para receber o link de redefinição.
        </AuthHead>

        {forgotSent ? (
          <div className="panel panel--accent stack" style={{ textAlign: 'center' }}>
            <p className="notice notice--success">
              <Mail size={18} />
              Se o e-mail existir, enviamos um link de redefinição de senha. Confira sua caixa de
              entrada (e o spam).
            </p>
            <button type="button" className="link-button" onClick={() => switchMode('login')}>
              Voltar ao login
            </button>
          </div>
        ) : (
          <form onSubmit={handleForgotSubmit} className="panel panel--accent stack">
            <div className="field">
              <label htmlFor="forgot-email">E-mail</label>
              <input
                id="forgot-email"
                type="email"
                className="input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
              />
            </div>

            {error && (
              <p className="notice notice--error">
                <TriangleAlert size={18} />
                {error}
              </p>
            )}

            <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
              {submitting ? 'Enviando…' : 'Enviar link de redefinição'}
            </button>
            <button type="button" className="link-button" onClick={() => switchMode('login')}>
              Voltar ao login
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="auth">
      <AuthHead title="Painel administrativo">
        Entre com sua conta para gerenciar o cardápio, acompanhar as avaliações e enviar avisos.
      </AuthHead>

      <form onSubmit={handleSubmit} className="panel panel--accent stack">
        <div className="field">
          <label htmlFor="admin-email">E-mail</label>
          <input
            id="admin-email"
            type="email"
            className="input"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
          />
        </div>

        <div className="field">
          <label htmlFor="admin-password">Senha</label>
          <input
            id="admin-password"
            type="password"
            className="input"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>

        {error && (
          <p className="notice notice--error">
            <TriangleAlert size={18} />
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          <LogIn size={16} /> {submitting ? 'Entrando…' : 'Entrar'}
        </button>
        <div className="auth__links">
          <button type="button" className="link-button" onClick={() => switchMode('forgot')}>
            Esqueci minha senha
          </button>
        </div>
      </form>

      <p className="muted auth__foot">
        O acesso ao painel é por convite de um administrador. Avaliações e consulta ao cardápio não
        exigem login.
      </p>
    </div>
  );
}
