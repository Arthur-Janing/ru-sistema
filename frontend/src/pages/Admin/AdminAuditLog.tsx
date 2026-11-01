import { useEffect, useMemo, useState } from 'react';
import { ScrollText, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { AUDIT_AREAS, auditActionLabel, isSensitiveAction, summarizeAudit } from '../../lib/audit';
import { toISO, todayISO } from '../../lib/dates';
import type { AdminUser, AuditLogPage } from '../../types';

const PAGE_SIZE = 50;
// padrão: os últimos 30 dias
const DEFAULT_DAYS = 30;

interface Filters {
  from: string;
  to: string;
  area: string;
  actorId: string;
}

interface Loaded extends AuditLogPage {
  // consulta que trouxe estas linhas (queryOf dos filtros)
  query: string;
  error: string | null;
}

function defaultFilters(): Filters {
  const start = new Date();
  start.setDate(start.getDate() - (DEFAULT_DAYS - 1));
  return { from: toISO(start), to: todayISO(), area: '', actorId: '' };
}

function queryOf(filters: Filters, before?: number): string {
  const params = new URLSearchParams({ from: filters.from, to: filters.to, limit: `${PAGE_SIZE}` });
  const area = AUDIT_AREAS.find((a) => a.id === filters.area);
  if (area) params.set('actions', area.actions.join(','));
  if (filters.actorId) params.set('actorId', filters.actorId);
  if (before) params.set('before', `${before}`);
  return params.toString();
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// RF12 / RNF Segurança — aba Logs, só do super admin (a aba nem aparece para
// os outros, e GET /audit-log confere no backend com requireSuperAdmin):
// tudo o que foi feito no painel, por quem e quando, com o que foi enviado.
export function AdminAuditLog() {
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const query = queryOf(filters);
  // resultado da última consulta; carregando enquanto ele não é o dos
  // filtros atuais (sem setState síncrono no efeito)
  const [result, setResult] = useState<Loaded | null>(null);
  const loading = result?.query !== query;
  const entries = loading ? [] : result.entries;
  const nextBefore = loading ? null : result.nextBefore;
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const error = (!loading && result.error) || moreError;
  // contas do painel: filtro "Pessoa" e o nome do alvo nas ações de usuários
  const [users, setUsers] = useState<AdminUser[]>([]);

  useEffect(() => {
    api
      .get<AdminUser[]>('/auth/users')
      .then(setUsers)
      // sem a lista, o filtro por pessoa só fica vazio; o log continua
      .catch(() => setUsers([]));
  }, []);

  useEffect(() => {
    let stale = false;
    api
      .get<AuditLogPage>(`/audit-log?${query}`)
      .then((page) => {
        if (!stale) setResult({ query, ...page, error: null });
      })
      .catch((err) => {
        if (stale) return;
        setResult({
          query,
          entries: [],
          nextBefore: null,
          error: err instanceof ApiError ? err.message : 'Não foi possível carregar os logs',
        });
      });
    return () => {
      stale = true;
    };
  }, [query]);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await api.get<AuditLogPage>(`/audit-log?${queryOf(filters, nextBefore)}`);
      setResult((current) =>
        current?.query === query
          ? {
              ...current,
              entries: [...current.entries, ...page.entries],
              nextBefore: page.nextBefore,
            }
          : current
      );
    } catch (err) {
      setMoreError(err instanceof ApiError ? err.message : 'Não foi possível carregar mais logs');
    } finally {
      setLoadingMore(false);
    }
  }

  const userName = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);
  // quem tem acesso ao painel (quem pode ter feito alguma ação)
  const actors = users.filter((u) => u.role !== 'usuario' || u.id === filters.actorId);

  // mesmo cuidado do EvaluationFiltersBar: "De" depois de "Até" arrasta a
  // outra ponta em vez de mandar um período invertido (400)
  function changeFrom(from: string) {
    setFilters((f) => ({ ...f, from, to: f.to < from ? from : f.to }));
  }
  function changeTo(to: string) {
    setFilters((f) => ({ ...f, to, from: f.from > to ? to : f.from }));
  }

  return (
    <div className="stack">
      <p className="muted">
        Tudo o que foi feito no painel: cardápio, perguntas, avisos, denúncias, usuários e
        exportações. Só aparece o que deu certo. Login e troca de senha não entram.
      </p>

      <div className="filters-bar" role="group" aria-label="Filtros do log">
        <div className="field">
          <label htmlFor="log-de">De</label>
          <input
            id="log-de"
            type="date"
            className="input"
            value={filters.from}
            max={filters.to}
            onChange={(e) => e.target.value && changeFrom(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="log-ate">Até</label>
          <input
            id="log-ate"
            type="date"
            className="input"
            value={filters.to}
            min={filters.from}
            onChange={(e) => e.target.value && changeTo(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="log-area">Área</label>
          <select
            id="log-area"
            className="input"
            value={filters.area}
            onChange={(e) => setFilters((f) => ({ ...f, area: e.target.value }))}
          >
            <option value="">Todas</option>
            {AUDIT_AREAS.map((area) => (
              <option key={area.id} value={area.id}>
                {area.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="log-pessoa">Pessoa</label>
          <select
            id="log-pessoa"
            className="input"
            value={filters.actorId}
            onChange={(e) => setFilters((f) => ({ ...f, actorId: e.target.value }))}
          >
            <option value="">Todas</option>
            {actors.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}

      <div className="panel panel--flush">
        {loading ? (
          <div className="stack--tight" style={{ padding: 'var(--space-4)' }} aria-busy="true">
            <div className="skeleton" style={{ height: 32 }} />
            <div className="skeleton" style={{ height: 32 }} />
            <div className="skeleton" style={{ height: 32 }} />
          </div>
        ) : entries.length === 0 ? (
          !error && (
            <div className="empty-state">
              <ScrollText size={28} />
              <p>Nenhuma ação registrada com esses filtros.</p>
            </div>
          )
        ) : (
          <div className="table-wrap">
            <table className="table table--stack table--in-panel audit-table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Quem</th>
                  <th>Ação</th>
                  <th>O que mudou</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const target = entry.targetId ? userName.get(entry.targetId) : undefined;
                  const summary = [target, summarizeAudit(entry)].filter(Boolean).join(' · ');
                  return (
                    <tr key={entry.id}>
                      <td data-label="Quando" className="audit-table__when">
                        {formatWhen(entry.createdAt)}
                      </td>
                      <td data-label="Quem">
                        {entry.actorName ?? <span className="muted">Conta removida</span>}
                      </td>
                      <td data-label="Ação">
                        <span
                          className={
                            isSensitiveAction(entry.action) ? 'badge badge-mustard' : 'badge'
                          }
                        >
                          {auditActionLabel(entry.action)}
                        </span>
                      </td>
                      <td data-label="O que mudou">
                        <div className="stack--tight">
                          {summary && <span>{summary}</span>}
                          <details className="audit-details">
                            <summary>Ver detalhes</summary>
                            <pre>
                              {JSON.stringify({ alvo: entry.targetId, ...entry.details }, null, 2)}
                            </pre>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && nextBefore && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={loadMore}
          disabled={loadingMore}
        >
          {loadingMore ? 'Carregando…' : 'Carregar mais'}
        </button>
      )}
    </div>
  );
}
