import { useState, type FormEvent } from 'react';
import { LogIn, TriangleAlert } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

// RF12 — login real (Supabase Auth via API), sem senha fixa.
export function AdminLogin() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch {
      setError('E-mail ou senha inválidos.');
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
            color: 'var(--color-mustard-ink)',
            borderColor: 'var(--color-mustard-ink)',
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
      </form>

      <p className="muted" style={{ textAlign: 'center' }}>
        Avaliações e consulta ao cardápio não exigem login.
      </p>
    </div>
  );
}
