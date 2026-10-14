import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  KanbanSquare,
  List,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { api, ApiError, downloadAuthenticated } from '../../lib/api';
import { todayISO } from '../../lib/dates';
import { addDays } from '../../lib/evaluation';
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import {
  agingBuckets,
  categoryBreakdown,
  compareReports,
  computeReportKpis,
  DEFAULT_REPORT_FILTERS,
  formatDays,
  formatHours,
  hasActiveFilters,
  isOpen,
  matchesReportFilters,
  REPORT_CATEGORY_LABELS,
  REPORT_CATEGORY_OPTIONS,
  REPORT_PRIORITY_OPTIONS,
  REPORT_SLA_DAYS,
  treatmentOf,
  type ReportFilters,
} from '../../lib/reports';
import type {
  AdminUser,
  EvaluationRow,
  Question,
  ReportTreatment,
  ReportTreatmentStatus,
} from '../../types';
import { filtersQuery } from './filters';
import { ReportBoard } from './ReportBoard';
import { ReportDrawer, type AdminOption } from './ReportDrawer';
import { ReportTable } from './ReportTable';

// Denúncias ficam em aberto por mais tempo do que o período padrão do
// painel (30 dias), então aqui o padrão é mais largo; o máximo da API é 366.
const DEFAULT_PERIOD_DAYS = 90;
const VIEW_KEY = 'ru_admin_denuncias_view';

type View = 'quadro' | 'lista';
// recorte da lista por situação (o quadro já separa em colunas)
type ListScope = 'abertas' | 'resolvidas' | 'todas';

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'lista' ? 'lista' : 'quadro';
  } catch {
    return 'quadro';
  }
}

interface Props {
  questions: Question[];
  currentUser: AdminOption;
}

// RF08 Comentários dos Usuários (canal Avaliar / Denunciar) — gestão das
// denúncias no estilo CRM. Cada denúncia é um chamado com protocolo,
// situação, prioridade, categoria, responsável e prazo de 7 dias (o mesmo
// SLA do Dashboard). A tela abre com os indicadores do período, o funil em
// quadro (arrastar entre colunas muda a situação) ou em lista, e a ficha de
// cada denúncia com a linha do tempo do que foi feito (sql/019).
export function AdminReports({ questions, currentUser }: Props) {
  const [period, setPeriod] = useState(() => {
    const to = todayISO();
    return { from: addDays(to, -(DEFAULT_PERIOD_DAYS - 1)), to };
  });
  const [loaded, setLoaded] = useState<{ query: string; rows: EvaluationRow[]; at: Date } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [admins, setAdmins] = useState<AdminOption[]>([]);
  const [view, setView] = useState<View>(readView);
  const [listScope, setListScope] = useState<ListScope>('abertas');
  const [filters, setFilters] = useState<ReportFilters>(DEFAULT_REPORT_FILTERS);
  const [selected, setSelected] = useState<{
    id: string;
    initialStatus?: ReportTreatmentStatus;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // sempre baixa todas as denúncias do período e filtra aqui: indicadores,
  // colunas e contadores saem da mesma resposta
  const query = filtersQuery({ ...period, commentKind: 'denuncia' });

  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationRow[]>(`/evaluations?${query}`)
      .then((rows) => {
        if (!cancelled) {
          setLoaded({ query, rows, at: new Date() });
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Não foi possível carregar as denúncias'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  // admins que podem ser responsáveis; sem a lista, a ficha ainda oferece
  // "eu" e o responsável atual
  useEffect(() => {
    let cancelled = false;
    api
      .get<AdminUser[]>('/auth/users')
      .then((users) => {
        if (!cancelled) {
          setAdmins(users.filter((u) => u.role === 'admin').map(({ id, name }) => ({ id, name })));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const questionsById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const reasonLabels = useMemo(
    () => new Map(questions.flatMap((q) => q.reasons.map((r) => [r.id, r.label] as const))),
    [questions]
  );

  const current = loaded?.query === query ? loaded : null;
  const all = current?.rows ?? null;
  const now = useMemo(() => current?.at ?? new Date(), [current]);
  const kpis = useMemo(() => (all ? computeReportKpis(all, now) : null), [all, now]);
  const aging = useMemo(() => (all ? agingBuckets(all, now) : []), [all, now]);
  const categories = useMemo(() => (all ? categoryBreakdown(all) : []), [all]);
  const filtered = useMemo(
    () =>
      all
        ? all
            .filter((row) => matchesReportFilters(row, filters, currentUser.id, now))
            .sort(compareReports)
        : null,
    [all, filters, currentUser.id, now]
  );
  const scopeCounts = useMemo(() => {
    const total = filtered?.length ?? 0;
    const open = filtered?.filter((r) => isOpen(treatmentOf(r).status)).length ?? 0;
    return { abertas: open, resolvidas: total - open, todas: total };
  }, [filtered]);
  const listRows =
    filtered?.filter((r) => {
      const open = isOpen(treatmentOf(r).status);
      return listScope === 'todas' || (listScope === 'abertas' ? open : !open);
    }) ?? null;

  const selectedRow = selected && all ? all.find((r) => r.id === selected.id) : undefined;

  function changeView(next: View) {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // sem storage: a escolha vale só nesta visita
    }
  }

  function setFilter<K extends keyof ReportFilters>(key: K, value: ReportFilters[K]) {
    setFilters((f) => ({ ...f, [key]: value }));
  }

  function applyTreatment(id: string, treatment: ReportTreatment) {
    setLoaded((prev) =>
      prev ? { ...prev, rows: prev.rows.map((r) => (r.id === id ? { ...r, treatment } : r)) } : prev
    );
  }

  // Mudar a situação pelo quadro. Resolver pede a anotação do que foi feito,
  // então abre a ficha já com "Resolvida" escolhida.
  async function moveReport(id: string, status: ReportTreatmentStatus) {
    if (status === 'resolvida') {
      setSelected({ id, initialStatus: 'resolvida' });
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const treatment = await api.patch<ReportTreatment>(`/evaluations/${id}/treatment`, {
        status,
      });
      applyTreatment(id, treatment);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível mudar a situação.');
    } finally {
      setBusyId(null);
    }
  }

  function changeFrom(from: string) {
    setPeriod((p) => ({ from, to: p.to < from ? from : p.to }));
  }
  function changeTo(to: string) {
    setPeriod((p) => ({ to, from: p.from > to ? to : p.from }));
  }

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      await downloadAuthenticated(
        `/evaluations/export?${query}`,
        `denuncias-${period.from}-a-${period.to}.csv`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  const agingMax = Math.max(1, ...aging.map((b) => b.count));
  const categoryMax = Math.max(1, ...categories.map((c) => c.total));
  const assigneeChoices = [...admins].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  return (
    <div className="stack">
      <div className="section-head">
        <div className="section-head__text">
          <span className="eyebrow eyebrow--blue">Canal Avaliar / Denunciar</span>
          <h2>Gestão de denúncias</h2>
          <p className="muted">
            Cada denúncia é um chamado: situação, prioridade, responsável e prazo de{' '}
            {REPORT_SLA_DAYS} dias.
          </p>
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--space-2)' }}>
          <div className="segmented segmented--compact" role="group" aria-label="Visualização">
            <button
              type="button"
              aria-pressed={view === 'quadro'}
              onClick={() => changeView('quadro')}
            >
              <KanbanSquare size={15} aria-hidden="true" /> Quadro
            </button>
            <button
              type="button"
              aria-pressed={view === 'lista'}
              onClick={() => changeView('lista')}
            >
              <List size={15} aria-hidden="true" /> Lista
            </button>
          </div>
          <button
            className="btn btn-sm btn-secondary"
            onClick={handleExport}
            disabled={exporting || !all || all.length === 0}
          >
            <Download size={16} /> {exporting ? 'Exportando…' : 'Exportar CSV'}
          </button>
        </div>
      </div>

      {error && (
        <p className="notice notice--error" role="alert">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      {kpis ? (
        <div className="stat-grid report-kpis" role="group" aria-label="Indicadores das denúncias">
          <div className={`stat-card ${kpis.open > 0 ? 'stat-card--warn' : 'stat-card--good'}`}>
            <span className="stat-card__label">Em aberto</span>
            <span className="stat-card__value">{kpis.open}</span>
            <span className="stat-card__hint">
              {kpis.untouched} sem nenhuma ação · {kpis.inProgress} em apuração
            </span>
          </div>
          <button
            type="button"
            className={`stat-card stat-card--button ${
              kpis.overdue > 0 ? 'stat-card--bad' : 'stat-card--good'
            }`}
            aria-pressed={filters.onlyOverdue}
            onClick={() => setFilter('onlyOverdue', !filters.onlyOverdue)}
          >
            <span className="stat-card__label">Atrasadas</span>
            <span className="stat-card__value">{kpis.overdue}</span>
            <span className="stat-card__hint">
              abertas há mais de {REPORT_SLA_DAYS} dias
              {filters.onlyOverdue ? ' · filtrando' : ''}
            </span>
          </button>
          <div className={`stat-card${kpis.critical > 0 ? ' stat-card--bad' : ''}`}>
            <span className="stat-card__label">Alta / urgente</span>
            <span className="stat-card__value">{kpis.critical}</span>
            <span className="stat-card__hint">abertas com prioridade alta ou urgente</span>
          </div>
          <button
            type="button"
            className={`stat-card stat-card--button${kpis.unassigned > 0 ? ' stat-card--warn' : ''}`}
            aria-pressed={filters.assignee === 'sem'}
            onClick={() => setFilter('assignee', filters.assignee === 'sem' ? 'todos' : 'sem')}
          >
            <span className="stat-card__label">Sem responsável</span>
            <span className="stat-card__value">{kpis.unassigned}</span>
            <span className="stat-card__hint">
              abertas sem ninguém designado
              {filters.assignee === 'sem' ? ' · filtrando' : ''}
            </span>
          </button>
          <div className="stat-card stat-card--good">
            <span className="stat-card__label">Resolvidas</span>
            <span className="stat-card__value">{kpis.resolved}</span>
            <span className="stat-card__hint">
              {kpis.resolved > 0
                ? `${Math.round((kpis.resolvedOnTime / kpis.resolved) * 100)}% dentro do prazo`
                : 'nenhuma no período'}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-card__label">Tempo médio</span>
            <span className="stat-card__value stat-card__value--text">
              {formatDays(kpis.avgResolutionDays)}
            </span>
            <span className="stat-card__hint">
              para resolver · 1ª ação em {formatHours(kpis.avgFirstResponseHours)}
            </span>
          </div>
        </div>
      ) : (
        !error && <div className="skeleton" style={{ height: 110 }} aria-busy="true" />
      )}

      {all && all.length > 0 && (
        <div className="report-overview">
          <div className="panel">
            <div className="panel-head">
              <h3>Idade das abertas</h3>
            </div>
            <ul className="bar-list">
              {aging.map((bucket) => (
                <li key={bucket.id} className={`bar-list__item bar-list__item--${bucket.id}`}>
                  <span className="bar-list__label">{bucket.label}</span>
                  <span className="bar-list__track" aria-hidden="true">
                    <span
                      className="bar-list__fill"
                      style={{ width: `${(bucket.count / agingMax) * 100}%` }}
                    />
                  </span>
                  <span className="bar-list__value">{bucket.count}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel">
            <div className="panel-head">
              <h3>Por categoria</h3>
              <span className="muted small">total · em aberto</span>
            </div>
            <ul className="bar-list">
              {categories.map((c) => {
                const value = c.category ?? 'sem';
                return (
                  <li key={value} className="bar-list__item">
                    <button
                      type="button"
                      className="bar-list__label bar-list__label--button"
                      aria-pressed={filters.category === value}
                      onClick={() =>
                        setFilter('category', filters.category === value ? 'todas' : value)
                      }
                    >
                      {c.category ? REPORT_CATEGORY_LABELS[c.category] : 'Sem categoria'}
                    </button>
                    <span className="bar-list__track" aria-hidden="true">
                      <span
                        className="bar-list__fill"
                        style={{ width: `${(c.total / categoryMax) * 100}%` }}
                      />
                    </span>
                    <span className="bar-list__value">
                      {c.total} · {c.open}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <div className="filters-bar report-filters" role="group" aria-label="Filtros das denúncias">
        <div className="field report-filters__search">
          <label htmlFor="denuncias-busca">Buscar</label>
          <div className="input-icon">
            <Search size={15} aria-hidden="true" />
            <input
              id="denuncias-busca"
              type="search"
              className="input"
              placeholder="Protocolo, texto ou anotação"
              value={filters.search}
              onChange={(e) => setFilter('search', e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="denuncias-de">De</label>
          <input
            id="denuncias-de"
            type="date"
            className="input"
            value={period.from}
            max={period.to}
            onChange={(e) => e.target.value && changeFrom(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="denuncias-ate">Até</label>
          <input
            id="denuncias-ate"
            type="date"
            className="input"
            value={period.to}
            min={period.from}
            onChange={(e) => e.target.value && changeTo(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="denuncias-prioridade">Prioridade</label>
          <select
            id="denuncias-prioridade"
            className="input"
            value={filters.priority}
            onChange={(e) => setFilter('priority', e.target.value as ReportFilters['priority'])}
          >
            <option value="todas">Todas</option>
            {REPORT_PRIORITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="denuncias-categoria">Categoria</label>
          <select
            id="denuncias-categoria"
            className="input"
            value={filters.category}
            onChange={(e) => setFilter('category', e.target.value as ReportFilters['category'])}
          >
            <option value="todas">Todas</option>
            <option value="sem">Sem categoria</option>
            {REPORT_CATEGORY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="denuncias-responsavel">Responsável</label>
          <select
            id="denuncias-responsavel"
            className="input"
            value={filters.assignee}
            onChange={(e) => setFilter('assignee', e.target.value)}
          >
            <option value="todos">Todos</option>
            <option value="meus">Minhas</option>
            <option value="sem">Sem responsável</option>
            {assigneeChoices.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="denuncias-refeicao">Refeição</label>
          <select
            id="denuncias-refeicao"
            className="input"
            value={filters.meal}
            onChange={(e) => setFilter('meal', e.target.value as ReportFilters['meal'])}
          >
            <option value="todas">Todas</option>
            {MEALS.map((meal) => (
              <option key={meal} value={meal}>
                {MEAL_LABELS[meal]}
              </option>
            ))}
          </select>
        </div>
        <div className="field report-filters__actions">
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={filters.onlyOverdue}
              onChange={(e) => setFilter('onlyOverdue', e.target.checked)}
            />
            Só atrasadas
          </label>
          {hasActiveFilters(filters) && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setFilters(DEFAULT_REPORT_FILTERS)}
            >
              <RotateCcw size={14} /> Limpar filtros
            </button>
          )}
        </div>
      </div>

      {all && all.length === 0 && (
        <div className="empty-state panel">
          <ShieldCheck size={28} />
          <strong>Nenhuma denúncia no período</strong>
          <p>Nada foi enviado como denúncia entre essas datas. Tente ampliar o período.</p>
        </div>
      )}

      {filtered && all && all.length > 0 && filtered.length === 0 && (
        <div className="empty-state panel">
          <ShieldAlert size={28} />
          <strong>Nenhuma denúncia com esses filtros</strong>
          <p>Ajuste ou limpe os filtros para ver as outras denúncias do período.</p>
        </div>
      )}

      {filtered && filtered.length > 0 && view === 'quadro' && (
        <ReportBoard
          rows={filtered}
          now={now}
          busyId={busyId}
          onOpen={(id) => setSelected({ id })}
          onMove={moveReport}
        />
      )}

      {filtered && filtered.length > 0 && view === 'lista' && listRows && (
        <div className="stack--tight">
          <div className="segmented segmented--compact" role="group" aria-label="Situação">
            {(
              [
                ['abertas', 'Em aberto'],
                ['resolvidas', 'Resolvidas'],
                ['todas', 'Todas'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={listScope === value}
                onClick={() => setListScope(value)}
              >
                {label} ({scopeCounts[value]})
              </button>
            ))}
          </div>
          {listRows.length > 0 ? (
            <ReportTable rows={listRows} now={now} onOpen={(id) => setSelected({ id })} />
          ) : (
            <div className="empty-state panel">
              <ShieldCheck size={28} />
              <strong>
                {listScope === 'abertas' ? 'Nenhuma denúncia em aberto' : 'Nenhuma denúncia'}
              </strong>
              <p>
                {listScope === 'abertas'
                  ? 'Tudo o que chegou neste período já foi resolvido.'
                  : 'Nenhuma denúncia com essa situação.'}
              </p>
            </div>
          )}
        </div>
      )}

      {selectedRow && (
        <ReportDrawer
          key={`${selectedRow.id}-${selected?.initialStatus ?? ''}`}
          row={selectedRow}
          questionsById={questionsById}
          reasonLabels={reasonLabels}
          admins={admins}
          me={currentUser}
          now={now}
          initialStatus={selected?.initialStatus}
          onSaved={applyTreatment}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
