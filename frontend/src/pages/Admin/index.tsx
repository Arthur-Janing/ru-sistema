import { useEffect, useState } from 'react';
import {
  Bell,
  ListChecks,
  LayoutDashboard,
  LogOut,
  ShieldAlert,
  TriangleAlert,
  UtensilsCrossed,
  Users,
  History,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { api, ApiError } from '../../lib/api';
import type { EvaluationFilters, Question } from '../../types';
import { AdminLogin } from './AdminLogin';
import { AdminMenuManager } from './AdminMenuManager';
import { AdminDashboard } from './AdminDashboard';
import { AdminEvaluationsHistory } from './AdminEvaluationsHistory';
import { AdminQuestions } from './AdminQuestions';
import { AdminUsers } from './AdminUsers';
import { AdminNotifications } from './AdminNotifications';
import { defaultFilters } from './filters';

type AdminTab = 'dashboard' | 'historico' | 'perguntas' | 'cardapio' | 'avisos' | 'usuarios';

// abas que não dependem das perguntas da avaliação (não esperam carregá-las)
const STANDALONE_TABS: AdminTab[] = ['cardapio', 'avisos', 'usuarios'];

const TABS: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'historico', label: 'Histórico', icon: History },
  { id: 'perguntas', label: 'Perguntas', icon: ListChecks },
  { id: 'cardapio', label: 'Cardápio', icon: UtensilsCrossed },
  { id: 'avisos', label: 'Avisos', icon: Bell },
  { id: 'usuarios', label: 'Usuários', icon: Users },
];

// RF12 Gerenciamento de Usuários (gate por papel) + RF01/02/09/10/11/13/15/16.
// A checagem de papel aqui é só conveniência de UI — toda rota sensível
// (POST/DELETE /menu, /evaluations de admin, /questions, /notifications de admin) já exige admin no
// backend (requireAdmin).
export function AdminPage() {
  const { user, loading, logout } = useAuth();
  const [tab, setTab] = useState<AdminTab>('dashboard');
  // filtros compartilhados entre Dashboard e Histórico, e as perguntas
  // (com motivos) usadas nos filtros, nos rótulos e na aba Perguntas
  const [filters, setFilters] = useState<EvaluationFilters>(defaultFilters);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    api
      .get<Question[]>('/questions')
      .then(setQuestions)
      .catch((err) =>
        setQuestionsError(
          err instanceof ApiError ? err.message : 'Não foi possível carregar as perguntas'
        )
      );
  }, [isAdmin]);

  if (loading) {
    return (
      <div className="page">
        <div className="skeleton" style={{ height: 120 }} />
      </div>
    );
  }

  if (!user) {
    return <AdminLogin />;
  }

  if (user.role !== 'admin') {
    return (
      <div className="page">
        <p className="notice notice--error">
          <ShieldAlert size={18} />
          Sua conta ({user.name}) não tem acesso ao painel administrativo.
        </p>
        <button className="btn" onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </div>
    );
  }

  return (
    <div className="page page--wide">
      <header className="page-head row row--between row--wrap">
        <div>
          <h1>Painel administrativo</h1>
          <p className="muted">Olá, {user.name}</p>
        </div>
        <button className="btn" onClick={logout}>
          <LogOut size={16} /> Sair
        </button>
      </header>

      <div
        className="row"
        style={{ gap: 0, borderBottom: '1px solid var(--color-steel)', overflowX: 'auto' }}
      >
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className="btn"
            style={{
              flex: 'none',
              border: 'none',
              borderBottom:
                tab === id ? '2px solid var(--color-ufsc-blue)' : '2px solid transparent',
              borderRadius: 0,
              background: 'transparent',
              color: tab === id ? 'var(--color-ufsc-blue)' : '#5c5e52',
            }}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      {questionsError && !STANDALONE_TABS.includes(tab) && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {questionsError}
        </p>
      )}
      {!questions && !questionsError && !STANDALONE_TABS.includes(tab) && (
        <div className="skeleton" style={{ height: 160 }} aria-busy="true" />
      )}

      {questions && tab === 'dashboard' && (
        <AdminDashboard filters={filters} onFiltersChange={setFilters} questions={questions} />
      )}
      {questions && tab === 'historico' && (
        <AdminEvaluationsHistory
          filters={filters}
          onFiltersChange={setFilters}
          questions={questions}
        />
      )}
      {questions && tab === 'perguntas' && (
        <AdminQuestions questions={questions} onQuestionsChange={setQuestions} />
      )}
      {tab === 'cardapio' && <AdminMenuManager />}
      {tab === 'avisos' && <AdminNotifications />}
      {tab === 'usuarios' && <AdminUsers />}
    </div>
  );
}
