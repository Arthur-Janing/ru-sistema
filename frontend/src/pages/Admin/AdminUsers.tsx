import { useEffect, useState, type FormEvent } from 'react';
import { MailPlus, RotateCw, TriangleAlert, Users, X } from 'lucide-react';
import { ConfirmDialog } from '../../components/Dialog';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import type { AdminPermission, AdminUser, Role } from '../../types';

const ROLE_OPTIONS: { value: Role; label: string; hint: string }[] = [
  {
    value: 'admin',
    label: 'Admin',
    hint: 'Acessa todo o painel: cardápio, avaliações, denúncias, avisos e usuários.',
  },
  {
    value: 'nutricionista',
    label: 'Nutricionista',
    hint: 'Vê só as abas que você marcar na lista de usuários (nasce sem nenhuma). Nunca acessa Usuários.',
  },
  {
    value: 'usuario',
    label: 'Usuário',
    hint: 'Sem acesso ao painel (a conta continua existindo).',
  },
];

// O convite é só para quem usa o painel: aluno avalia sem conta (RF14), então
// "Usuário" não aparece aqui. Ele continua na troca de papel das contas
// existentes, para tirar o acesso ao painel sem apagar a conta.
const INVITE_ROLE_OPTIONS = ROLE_OPTIONS.filter((option) => option.value !== 'usuario');

const ROLE_BADGES: Record<Role, string> = {
  admin: 'badge badge--solid badge-mustard',
  nutricionista: 'badge badge--solid badge-green',
  usuario: 'badge badge--solid',
};

// Abas que o admin pode liberar para a nutricionista, na ordem do painel.
// Usuários não entra: quem gerencia papéis poderia liberar tudo para si.
const PERMISSION_OPTIONS: { value: AdminPermission; label: string }[] = [
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'historico', label: 'Histórico' },
  { value: 'denuncias', label: 'Denúncias' },
  { value: 'perguntas', label: 'Perguntas' },
  { value: 'cardapio', label: 'Cardápio' },
  { value: 'avisos', label: 'Avisos' },
];

interface InviteForm {
  name: string;
  email: string;
  role: Role;
}

const EMPTY_INVITE: InviteForm = { name: '', email: '', role: 'admin' };

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

// RF12 Gerenciamento de Usuários — contas só por convite: o admin informa
// nome, e-mail e papel (admin ou nutricionista), e a pessoa recebe um link no
// e-mail para definir a própria senha. Aqui também se reenvia ou cancela um
// convite pendente, se troca o papel (admin/nutricionista/usuario — este
// último tira o acesso ao painel sem apagar a conta) e se escolhe quais abas do
// painel a nutricionista pode usar. Toda a checagem de verdade acontece no
// backend (requireAuth + requireAdmin em /auth/users*, requirePermission em
// cada rota do painel), esta tela só chama a API.
export function AdminUsers() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState<InviteForm>(EMPTY_INVITE);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<AdminUser | null>(null);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<AdminUser[]>('/auth/users');
      setUsers(data);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível carregar os usuários'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  function clearFeedback() {
    setError(null);
    setNotice(null);
    setFormError(null);
    setFormSuccess(null);
  }

  // convite novo entra no fim da lista; reenvio (mesma conta) troca a linha
  function upsertUser(invited: AdminUser) {
    setUsers((list) =>
      list.some((u) => u.id === invited.id)
        ? list.map((u) => (u.id === invited.id ? invited : u))
        : [...list, invited]
    );
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    clearFeedback();

    const name = form.name.trim();
    const email = form.email.trim();
    if (!name || !email) {
      setFormError('Informe o nome e o e-mail da pessoa.');
      return;
    }

    setInviting(true);
    try {
      const invited = await api.post<AdminUser>('/auth/users/invite', {
        name,
        email,
        role: form.role,
      });
      upsertUser(invited);
      setForm(EMPTY_INVITE);
      setFormSuccess(
        `Convite enviado para ${invited.email ?? email}. A pessoa define a senha pelo link do e-mail.`
      );
    } catch (err) {
      setFormError(errorMessage(err, 'Não foi possível enviar o convite.'));
    } finally {
      setInviting(false);
    }
  }

  async function handleResend(target: AdminUser) {
    if (!target.email) return;
    clearFeedback();
    setBusyId(target.id);
    try {
      const invited = await api.post<AdminUser>('/auth/users/invite', {
        name: target.name,
        email: target.email,
        role: target.role,
      });
      upsertUser(invited);
      setNotice(`Convite reenviado para ${target.email}.`);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível reenviar o convite.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelInvite(target: AdminUser) {
    clearFeedback();
    setBusyId(target.id);
    try {
      await api.delete(`/auth/users/${target.id}/invite`);
      setUsers((list) => list.filter((u) => u.id !== target.id));
      setNotice(`Convite de ${target.email ?? target.name} cancelado.`);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível cancelar o convite.'));
    } finally {
      setBusyId(null);
      setCancelTarget(null);
    }
  }

  async function handleRoleChange(id: string, role: Role) {
    clearFeedback();
    setBusyId(id);
    try {
      const updated = await api.patch<AdminUser>(`/auth/users/${id}/role`, { role });
      setUsers((list) => list.map((u) => (u.id === id ? updated : u)));
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível atualizar o papel.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handlePermissionToggle(
    target: AdminUser,
    permission: AdminPermission,
    on: boolean
  ) {
    clearFeedback();
    setBusyId(target.id);
    const permissions = PERMISSION_OPTIONS.map((o) => o.value).filter((p) =>
      p === permission ? on : target.permissions.includes(p)
    );
    try {
      const updated = await api.patch<AdminUser>(`/auth/users/${target.id}/permissions`, {
        permissions,
      });
      setUsers((list) => list.map((u) => (u.id === target.id ? updated : u)));
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível atualizar as abas liberadas.'));
    } finally {
      setBusyId(null);
    }
  }

  const active = users.filter((u) => !u.invitePending);
  const admins = active.filter((u) => u.role === 'admin').length;
  const nutritionists = active.filter((u) => u.role === 'nutricionista').length;
  const pending = users.length - active.length;
  const roleHint = INVITE_ROLE_OPTIONS.find((option) => option.value === form.role)?.hint;

  return (
    <div className="stack">
      <div className="section-head">
        <div className="section-head__text">
          <h2>Usuários</h2>
          <p className="muted">
            Quem entra no painel. O acesso é só por convite: a pessoa recebe um link por e-mail e
            define a própria senha.
          </p>
        </div>
        {!loading && users.length > 0 && (
          <span className="muted small">
            {plural(active.length, 'conta', 'contas')} · {plural(admins, 'admin', 'admins')}
            {nutritionists > 0 && ` · ${plural(nutritionists, 'nutricionista', 'nutricionistas')}`}
            {pending > 0 && ` · ${plural(pending, 'convite pendente', 'convites pendentes')}`}
          </span>
        )}
      </div>

      <form onSubmit={handleInvite} className="panel panel--accent stack" noValidate>
        <h3>Convidar pessoa</h3>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="invite-name">Nome</label>
            <input
              id="invite-name"
              className="input"
              required
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              autoComplete="off"
            />
          </div>

          <div className="field">
            <label htmlFor="invite-email">E-mail</label>
            <input
              id="invite-email"
              type="email"
              className="input"
              required
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              autoComplete="off"
            />
          </div>
        </div>

        <div className="field">
          <label id="invite-role-label">Papel</label>
          <div className="segmented" role="group" aria-labelledby="invite-role-label">
            {INVITE_ROLE_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={form.role === value}
                onClick={() => setForm((f) => ({ ...f, role: value }))}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="field__hint">{roleHint}</span>
        </div>

        {formError && (
          <p className="notice notice--error">
            <TriangleAlert size={18} />
            {formError}
          </p>
        )}
        {formSuccess && <p className="notice notice--success">{formSuccess}</p>}

        <div>
          <button type="submit" className="btn btn-primary" disabled={inviting}>
            <MailPlus size={16} /> {inviting ? 'Enviando…' : 'Enviar convite'}
          </button>
        </div>
      </form>

      {error && (
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {error}
        </p>
      )}
      {notice && <p className="notice notice--success">{notice}</p>}

      <div className="panel panel--flush">
        {loading ? (
          <div className="stack--tight" style={{ padding: 'var(--space-4)' }} aria-busy="true">
            <div className="skeleton" style={{ height: 32 }} />
            <div className="skeleton" style={{ height: 32 }} />
          </div>
        ) : users.length === 0 ? (
          <div className="empty-state">
            <Users size={28} />
            <p>Nenhum usuário cadastrado ainda.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table table--stack table--in-panel">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>E-mail</th>
                  <th>Papel</th>
                  <th>Abas liberadas</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.id === currentUser?.id;
                  const isBusy = busyId === user.id;

                  return (
                    <tr key={user.id}>
                      <td data-label="Nome">
                        <strong>{user.name}</strong>
                      </td>
                      <td data-label="E-mail">{user.email ?? <span className="muted">—</span>}</td>
                      <td data-label="Papel">
                        <span className="row row--wrap row--tight">
                          <span className={ROLE_BADGES[user.role]}>
                            {ROLE_OPTIONS.find((o) => o.value === user.role)?.label}
                          </span>
                          {user.isSuperAdmin && (
                            <span className="badge badge-blue">Super admin</span>
                          )}
                          {user.invitePending && <span className="badge">Convite pendente</span>}
                        </span>
                      </td>
                      <td data-label="Abas liberadas">
                        {user.role === 'admin' ? (
                          <span className="muted small">Todas</span>
                        ) : user.role === 'usuario' ? (
                          <span className="muted small">Sem acesso ao painel</span>
                        ) : (
                          <fieldset
                            className="flag-fields"
                            disabled={isBusy}
                            aria-label={`Abas liberadas para ${user.name}`}
                          >
                            {PERMISSION_OPTIONS.map((o) => (
                              <label key={o.value} className="checkbox-field">
                                <input
                                  type="checkbox"
                                  checked={user.permissions.includes(o.value)}
                                  onChange={(e) =>
                                    handlePermissionToggle(user, o.value, e.target.checked)
                                  }
                                />
                                {o.label}
                              </label>
                            ))}
                          </fieldset>
                        )}
                      </td>
                      <td data-label="Ação">
                        {isSelf ? (
                          <span className="muted small">Sua conta</span>
                        ) : user.isSuperAdmin ? (
                          // o backend recusa (409): super admin só muda por SQL (sql/023)
                          <span className="muted small">Papel fixo (super admin)</span>
                        ) : user.invitePending ? (
                          <span className="row row--wrap row--tight">
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              disabled={isBusy || !user.email}
                              onClick={() => handleResend(user)}
                            >
                              <RotateCw size={16} /> {isBusy ? 'Enviando…' : 'Reenviar convite'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              disabled={isBusy}
                              onClick={() => setCancelTarget(user)}
                            >
                              <X size={16} /> Cancelar convite
                            </button>
                          </span>
                        ) : (
                          <select
                            className="input role-select"
                            aria-label={`Papel de ${user.name}`}
                            value={user.role}
                            disabled={isBusy}
                            onChange={(e) => handleRoleChange(user.id, e.target.value as Role)}
                          >
                            {ROLE_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Cancelar convite?"
        confirmLabel="Cancelar convite"
        cancelLabel="Manter convite"
        danger
        busy={cancelTarget !== null && busyId === cancelTarget.id}
        onConfirm={() => cancelTarget && handleCancelInvite(cancelTarget)}
        onCancel={() => setCancelTarget(null)}
      >
        {cancelTarget && (
          <p>
            O link enviado para <strong>{cancelTarget.email ?? cancelTarget.name}</strong> deixa de
            valer e a conta pendente é apagada. Dá para convidar de novo depois.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
