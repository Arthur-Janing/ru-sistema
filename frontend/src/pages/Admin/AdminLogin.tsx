import { useState, type FormEvent } from 'react';
import { LogIn, Mail, TriangleAlert, UserPlus } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { api, ApiError } from '../../lib/api';
import { loginErrorMessage } from '../../lib/authErrors';

type Mode = 'login' | 'forgot' | 'signup';

const PASSWORD_MIN = 8;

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

// RF12 — login real (Supabase Auth via API), sem senha fixa. Também cobre:
// - "esqueci minha senha", via /auth/forgot-password;
// - criação de conta, via /auth/signup. Toda conta nasce como `usuario`, sem
//   acesso ao painel: só um admin já existente promove, na aba Usuários
//   (PATCH /auth/users/:id/role, admin-only no backend). Assim ninguém vira
//   admin sozinho, mas quem precisa do acesso consegue se cadastrar antes de
//   pedir a liberação.
export function AdminLogin() {
  const { login, error: authError } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  // começa com o aviso do AuthProvider, se houver (ex.: "Sua sessão expirou")
  const [error, setError] = useState<string | null>(authError ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setForgotSent(false);
    setPassword('');
    setConfirmPassword('');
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

  async function handleSignupSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Informe seu nome.');
      return;
    }
    if (password.length < PASSWORD_MIN) {
      setError(`A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post(
        '/auth/signup',
        { name: name.trim(), email: email.trim(), password },
        { auth: false }
      );
      // entra direto: a pessoa vê a tela de "conta criada, aguardando
      // liberação" (AdminPage) em vez de ter que digitar tudo de novo
      await login(email.trim(), password);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível criar a conta. Tente novamente.'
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

  if (mode === 'signup') {
    return (
      <div className="auth">
        <AuthHead title="Criar conta">
          A conta é criada sem acesso ao painel. Depois, peça a um administrador para liberar o seu
          acesso na aba Usuários.
        </AuthHead>

        <form onSubmit={handleSignupSubmit} className="panel panel--accent stack">
          <div className="field">
            <label htmlFor="signup-name">Nome</label>
            <input
              id="signup-name"
              className="input"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
          </div>

          <div className="field">
            <label htmlFor="signup-email">E-mail</label>
            <input
              id="signup-email"
              type="email"
              className="input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
            />
          </div>

          <div className="field">
            <label htmlFor="signup-password">Senha</label>
            <input
              id="signup-password"
              type="password"
              className="input"
              required
              minLength={PASSWORD_MIN}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              aria-describedby="signup-password-hint"
            />
            <span id="signup-password-hint" className="field__hint">
              Pelo menos {PASSWORD_MIN} caracteres.
            </span>
          </div>

          <div className="field">
            <label htmlFor="signup-password-confirm">Confirmar senha</label>
            <input
              id="signup-password-confirm"
              type="password"
              className="input"
              required
              minLength={PASSWORD_MIN}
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
            <UserPlus size={16} /> {submitting ? 'Criando…' : 'Criar conta'}
          </button>
          <button type="button" className="link-button" onClick={() => switchMode('login')}>
            Já tenho conta
          </button>
        </form>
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
          <button type="button" className="link-button" onClick={() => switchMode('signup')}>
            Criar conta
          </button>
        </div>
      </form>

      <p className="muted auth__foot">Avaliações e consulta ao cardápio não exigem login.</p>
    </div>
  );
}
