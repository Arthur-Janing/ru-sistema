import { useEffect, useState } from 'react';
import {
  Bell,
  KeyRound,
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
import { initials } from '../../lib/text';
import type { AnswerType, EvaluationFilters, Question } from '../../types';
import { AdminLogin } from './AdminLogin';
import { AdminMenuManager } from './AdminMenuManager';
import { AdminDashboard } from './AdminDashboard';
import { AdminEvaluationsHistory } from './AdminEvaluationsHistory';
import { AdminQuestions } from './AdminQuestions';
import { AdminReports } from './AdminReports';
import { AdminUsers } from './AdminUsers';
import { AdminNotifications } from './AdminNotifications';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { defaultFilters } from './filters';

type AdminTab =
  'dashboard' | 'historico' | 'denuncias' | 'perguntas' | 'cardapio' | 'avisos' | 'usuarios';

// abas que não dependem das perguntas da avaliação (não esperam carregá-las)
const STANDALONE_TABS: AdminTab[] = ['cardapio', 'avisos', 'usuarios'];

const TABS: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'historico', label: 'Histórico', icon: History },
  // RF08 — gestão das denúncias (CRM: quadro, responsável, prazo, histórico)
  { id: 'denuncias', label: 'Denúncias', icon: ShieldAlert },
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
  // tipos de resposta (escalas) — editáveis na aba Perguntas
  const [answerTypes, setAnswerTypes] = useState<AnswerType[] | null>(null);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    Promise.all([api.get<Question[]>('/questions'), api.get<AnswerType[]>('/answer-types')])
      .then(([loadedQuestions, loadedTypes]) => {
        setQuestions(loadedQuestions);
        setAnswerTypes(loadedTypes);
      })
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

  // Conta criada pela tela "Criar conta" (ou qualquer conta sem papel admin):
  // explica o próximo passo em vez de só negar — só um admin libera o acesso.
  if (user.role !== 'admin') {
    return (
      <div className="auth">
        <div className="auth__head">
          <span className="brand-mark brand-mark--lg" aria-hidden="true">
            RU
          </span>
          <h1>Acesso pendente</h1>
        </div>
        <p className="notice notice--error">
          <ShieldAlert size={18} />
          Sua conta ({user.name}) ainda não tem acesso ao painel administrativo.
        </p>
        <div className="panel panel--accent stack">
          <p>
            Para liberar o acesso, peça a alguém que já administra o painel para promover a sua
            conta na aba <strong>Usuários</strong>. Depois disso, é só entrar de novo.
          </p>
          {user.email && (
            <p className="muted">
              Informe o e-mail cadastrado: <strong>{user.email}</strong>
            </p>
          )}
          <button className="btn btn-secondary" onClick={logout}>
            <LogOut size={16} /> Sair
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page page--wide">
      <header className="admin-head">
        <div className="page-head__text">
          <span className="eyebrow eyebrow--blue">Gestão do RU · CIAE</span>
          <h1>Painel administrativo</h1>
        </div>
        <div className="admin-head__user">
          <span className="avatar-chip" aria-hidden="true">
            {initials(user.name) || '?'}
          </span>
          <div className="admin-head__who">
            <strong>{user.name}</strong>
            <span>Administrador</span>
          </div>
          <div className="admin-head__actions">
            <button
              className="btn btn-sm btn-secondary"
              type="button"
              onClick={() => setChangingPassword(true)}
            >
              <KeyRound size={16} /> Trocar senha
            </button>
            <button className="btn btn-sm btn-secondary" type="button" onClick={logout}>
              <LogOut size={16} /> Sair
            </button>
          </div>
        </div>
      </header>

      <ChangePasswordDialog open={changingPassword} onClose={() => setChangingPassword(false)} />

      {/* .admin-tabs rola na horizontal no celular (todas as abas alcançáveis
          com um deslize, ícone sobre o rótulo) e vira linha de abas no desktop */}
      <div className="admin-tabs" role="group" aria-label="Seções do painel">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className="admin-tabs__tab"
          >
            <Icon size={18} aria-hidden="true" /> {label}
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
        <AdminDashboard
          filters={filters}
          onFiltersChange={setFilters}
          questions={questions}
          onOpenReports={() => setTab('denuncias')}
        />
      )}
      {questions && tab === 'historico' && (
        <AdminEvaluationsHistory
          filters={filters}
          onFiltersChange={setFilters}
          questions={questions}
        />
      )}
      {questions && tab === 'denuncias' && (
        <AdminReports questions={questions} currentUser={{ id: user.id, name: user.name }} />
      )}
      {questions && answerTypes && tab === 'perguntas' && (
        <AdminQuestions
          questions={questions}
          onQuestionsChange={setQuestions}
          answerTypes={answerTypes}
          onAnswerTypesChange={setAnswerTypes}
        />
      )}
      {tab === 'cardapio' && <AdminMenuManager />}
      {tab === 'avisos' && <AdminNotifications />}
      {tab === 'usuarios' && <AdminUsers />}
    </div>
  );
}
