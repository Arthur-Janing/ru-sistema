import { useState, type FormEvent } from 'react';
import { LogIn, Mail, TriangleAlert } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { api, ApiError } from '../../lib/api';
import { loginErrorMessage } from '../../lib/authErrors';

// RF12 — login real (Supabase Auth via API), sem senha fixa. Também cobre a
// recuperação de senha (esqueci minha senha), via /auth/forgot-password.
export function AdminLogin() {
  const { login, error: authError } = useAuth();
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // começa com o aviso do AuthProvider, se houver (ex.: "Sua sessão expirou")
  const [error, setError] = useState<string | null>(authError ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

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

  function backToLogin() {
    setMode('login');
    setError(null);
    setForgotSent(false);
  }

  if (mode === 'forgot') {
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
          <h1>Redefinir senha</h1>
          <p className="muted">
            Informe seu e-mail de cadastro para receber o link de redefinição.
          </p>
        </header>

        {forgotSent ? (
          <div className="panel panel--accent stack" style={{ textAlign: 'center' }}>
            <p className="notice notice--success">
              <Mail size={18} />
              Se o e-mail existir, enviamos um link de redefinição de senha. Confira sua caixa de
              entrada (e o spam).
            </p>
            <button type="button" className="link-button" onClick={backToLogin}>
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
            <button type="button" className="link-button" onClick={backToLogin}>
              Voltar ao login
            </button>
          </form>
        )}
      </div>
    );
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
        <h1>Painel administrativo</h1>
        <p className="muted">Entre com sua conta para gerenciar o cardápio e ver os relatórios.</p>
      </header>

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
        <button type="button" className="link-button" onClick={() => setMode('forgot')}>
          Esqueci minha senha
        </button>
      </form>

      <p className="muted" style={{ textAlign: 'center' }}>
        Avaliações e consulta ao cardápio não exigem login.
      </p>
    </div>
  );
}
