import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  FileText,
  KeyRound,
  ListChecks,
  LayoutDashboard,
  LogOut,
  ScrollText,
  ShieldAlert,
  TriangleAlert,
  UtensilsCrossed,
  Users,
  History,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useScrollEdges } from '../../hooks/useScrollEdges';
import { api, ApiError } from '../../lib/api';
import { initials } from '../../lib/text';
import type { AdminPermission, AnswerType, EvaluationFilters, Question } from '../../types';
import { AdminLogin } from './AdminLogin';
import { AdminMenuManager } from './AdminMenuManager';
import { AdminDashboard } from './AdminDashboard';
import { AdminEvaluationsHistory } from './AdminEvaluationsHistory';
import { AdminQuestions } from './AdminQuestions';
import { AdminReports } from './AdminReports';
import { AdminUsers } from './AdminUsers';
import { AdminNotifications } from './AdminNotifications';
import { AdminAuditLog } from './AdminAuditLog';
import { AdminQrPoster } from './AdminQrPoster';
import { AdminMonthlyReport } from './AdminMonthlyReport';
import { todayISO } from '../../lib/dates';
import {
  lastClosedMonth,
  markReportNoticeSeen,
  monthLabel,
  shouldShowReportNotice,
} from '../../lib/monthly';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { defaultFilters } from './filters';

type AdminTab =
  | 'dashboard'
  | 'relatorio'
  | 'historico'
  | 'denuncias'
  | 'perguntas'
  | 'cardapio'
  | 'avisos'
  | 'usuarios'
  | 'logs';

// abas que não dependem das perguntas da avaliação (não esperam carregá-las)
const STANDALONE_TABS: AdminTab[] = ['relatorio', 'cardapio', 'avisos', 'usuarios', 'logs'];

// 'relatorio' não é aba: é uma tela do Dashboard (RF10 — o mês numa página
// para a CIAE), aberta pelo botão "Relatório mensal" ou pelo aviso do mês
const TABS: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'historico', label: 'Histórico', icon: History },
  // RF08 — gestão das denúncias (CRM: quadro, responsável, prazo, histórico)
  { id: 'denuncias', label: 'Denúncias', icon: ShieldAlert },
  { id: 'perguntas', label: 'Perguntas', icon: ListChecks },
  { id: 'cardapio', label: 'Cardápio', icon: UtensilsCrossed },
  { id: 'avisos', label: 'Avisos', icon: Bell },
  { id: 'usuarios', label: 'Usuários', icon: Users },
  // RF12 / RNF Segurança — tudo o que foi feito no painel, só super admin
  { id: 'logs', label: 'Logs', icon: ScrollText },
];

// abas que usam as perguntas da avaliação (filtros, rótulos, edição)
const QUESTION_TABS: AdminPermission[] = ['dashboard', 'historico', 'denuncias', 'perguntas'];

const ROLE_LABELS = { admin: 'Administrador', nutricionista: 'Nutricionista' } as const;

// RF12 Gerenciamento de Usuários (gate por papel e abas liberadas) +
// RF01/02/09/10/11/13/15/16. Admin vê todas as abas; a nutricionista só as que
// um admin liberou (permissions de GET /auth/me); Usuários é só admin e Logs
// só super admin (isSuperAdmin de GET /auth/me, marcado por SQL). Isso
// aqui é só conveniência de UI — o backend confere a mesma aba em cada rota
// (requirePermission/requireAdmin/requireSuperAdmin).
export function AdminPage() {
  const { user, loading, logout } = useAuth();
  const [selectedTab, setSelectedTab] = useState<AdminTab>('dashboard');
  // filtros compartilhados entre Dashboard e Histórico, e as perguntas
  // (com motivos) usadas nos filtros, nos rótulos e na aba Perguntas
  const [filters, setFilters] = useState<EvaluationFilters>(defaultFilters);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  // tipos de resposta (escalas) — editáveis na aba Perguntas
  const [answerTypes, setAnswerTypes] = useState<AnswerType[] | null>(null);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const isAdmin = user?.role === 'admin';
  const hasPanelAccess = isAdmin || user?.role === 'nutricionista';
  const permissions = user?.permissions ?? [];
  const isSuperAdmin = isAdmin && user?.isSuperAdmin === true;
  const visibleTabs = TABS.filter(({ id }) =>
    id === 'usuarios'
      ? isAdmin
      : id === 'logs'
        ? isSuperAdmin
        : permissions.includes(id as AdminPermission)
  );
  // o relatório mensal vem com o Dashboard (mesma permissão)
  const canSeeMonthlyReport = permissions.includes('dashboard');
  // RF10 — nos primeiros dias do mês, avisa que o relatório do mês fechado
  // está pronto (até abrir ou dispensar, neste navegador)
  const today = todayISO();
  const [reportNotice, setReportNotice] = useState(() => shouldShowReportNotice(today));
  const showReportNotice = reportNotice && canSeeMonthlyReport;
  function dismissReportNotice(open: boolean) {
    markReportNoticeSeen(today);
    setReportNotice(false);
    if (open) setSelectedTab('relatorio');
  }
  // aba escolhida, ou a primeira liberada se ela sumiu/nunca esteve liberada
  const tab =
    (selectedTab === 'relatorio' && canSeeMonthlyReport) ||
    visibleTabs.some((t) => t.id === selectedTab)
      ? selectedTab
      : (visibleTabs[0]?.id ?? null);
  // no relatório mensal, a aba Dashboard continua marcada
  const activeTab = tab === 'relatorio' ? 'dashboard' : tab;
  const needsQuestions = hasPanelAccess && QUESTION_TABS.some((p) => permissions.includes(p));

  // RNF Usabilidade — no celular a faixa de abas rola na horizontal: a borda
  // esmaece do lado em que ainda há abas e a aba ativa fica sempre à vista
  // (ex.: ao chegar em Denúncias pelo atalho do Dashboard)
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabsEdges = useScrollEdges(tabsRef, `${visibleTabs.length}:${loading}`);
  useEffect(() => {
    const strip = tabsRef.current;
    const current = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !current) return;
    // só a faixa rola (scrollIntoView também rolaria a página)
    const target = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
    strip.scrollTo?.({ left: Math.max(0, target), behavior: 'smooth' });
  }, [activeTab]);

  useEffect(() => {
    if (!needsQuestions) return;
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
  }, [needsQuestions]);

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

  // Conta sem papel admin (convidada como "Usuário" ou rebaixada): explica o
  // próximo passo em vez de só negar — só um admin libera o acesso.
  if (!hasPanelAccess) {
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
            <span>
              {isSuperAdmin ? 'Super admin' : ROLE_LABELS[user.role as keyof typeof ROLE_LABELS]}
            </span>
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
      <div
        ref={tabsRef}
        className="admin-tabs"
        data-more-start={tabsEdges.start || undefined}
        data-more-end={tabsEdges.end || undefined}
        role="group"
        aria-label="Seções do painel"
        hidden={visibleTabs.length === 0}
      >
        {visibleTabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSelectedTab(id)}
            aria-pressed={activeTab === id}
            className="admin-tabs__tab"
          >
            <Icon size={18} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {showReportNotice && (
        <div className="notice report-notice no-print" role="status">
          <FileText size={18} aria-hidden="true" />
          <span>
            O relatório mensal de <strong>{monthLabel(lastClosedMonth(today))}</strong> está pronto.
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => dismissReportNotice(true)}
          >
            Ver relatório
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon"
            aria-label="Dispensar aviso do relatório"
            onClick={() => dismissReportNotice(false)}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {!tab && (
        <div className="panel panel--accent stack">
          <p className="notice">
            <ShieldAlert size={18} />
            Nenhuma seção do painel foi liberada para a sua conta ainda.
          </p>
          <p className="muted">
            Peça a um administrador para marcar as abas que você vai usar em{' '}
            <strong>Usuários</strong>. Depois disso, é só recarregar a página.
          </p>
        </div>
      )}

      {tab && questionsError && !STANDALONE_TABS.includes(tab) && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {questionsError}
        </p>
      )}
      {tab && !questions && !questionsError && !STANDALONE_TABS.includes(tab) && (
        <div className="skeleton" style={{ height: 160 }} aria-busy="true" />
      )}

      {questions && tab === 'dashboard' && (
        <AdminDashboard
          filters={filters}
          onFiltersChange={setFilters}
          questions={questions}
          // atalho para Denúncias só se a aba estiver liberada (RF12)
          onOpenReports={
            permissions.includes('denuncias') ? () => setSelectedTab('denuncias') : undefined
          }
          onOpenMonthlyReport={() => setSelectedTab('relatorio')}
        />
      )}
      {questions && tab === 'historico' && (
        <AdminEvaluationsHistory
          filters={filters}
          onFiltersChange={setFilters}
          questions={questions}
          canTreat={permissions.includes('denuncias')}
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
      {tab === 'relatorio' && <AdminMonthlyReport onBack={() => setSelectedTab('dashboard')} />}
      {tab === 'cardapio' && <AdminMenuManager />}
      {tab === 'avisos' && (
        <div className="stack">
          <AdminNotifications />
          {/* RF05 — divulgação: cartaz com QR code para as mesas do RU */}
          <AdminQrPoster />
        </div>
      )}
      {tab === 'usuarios' && <AdminUsers />}
      {tab === 'logs' && <AdminAuditLog />}
    </div>
  );
}
