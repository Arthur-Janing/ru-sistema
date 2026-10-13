import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff, TriangleAlert, Users } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../hooks/useAuth';
import type { AdminUser, Role } from '../../types';

// RF12 Gerenciamento de Usuários — lista usuários e permite promover/rebaixar
// entre os papéis admin/usuario. Toda a checagem de verdade acontece no
// backend (requireAuth + requireAdmin em GET/PATCH /auth/users*), esta tela
// só chama a API.
export function AdminUsers() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<AdminUser[]>('/auth/users');
      setUsers(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os usuários');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function handleRoleChange(id: string, role: Role) {
    setUpdatingId(id);
    setError(null);
    try {
      const updated = await api.patch<AdminUser>(`/auth/users/${id}/role`, { role });
      setUsers((list) => list.map((u) => (u.id === id ? updated : u)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o papel.');
    } finally {
      setUpdatingId(null);
    }
  }

  const admins = users.filter((u) => u.role === 'admin').length;

  return (
    <div className="stack">
      <div className="section-head">
        <div className="section-head__text">
          <h2>Usuários</h2>
          <p className="muted">
            Quem entra no painel. Contas novas nascem como “Usuário”; só um admin promove.
          </p>
        </div>
        {!loading && users.length > 0 && (
          <span className="muted small">
            {users.length} {users.length === 1 ? 'conta' : 'contas'} · {admins}{' '}
            {admins === 1 ? 'admin' : 'admins'}
          </span>
        )}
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
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.id === currentUser?.id;
                  const isUpdating = updatingId === user.id;
                  const nextRole: Role = user.role === 'admin' ? 'usuario' : 'admin';

                  return (
                    <tr key={user.id}>
                      <td data-label="Nome">
                        <strong>{user.name}</strong>
                      </td>
                      <td data-label="E-mail">{user.email ?? <span className="muted">—</span>}</td>
                      <td data-label="Papel">
                        <span
                          className={
                            user.role === 'admin'
                              ? 'badge badge--solid badge-mustard'
                              : 'badge badge--solid'
                          }
                        >
                          {user.role === 'admin' ? 'Admin' : 'Usuário'}
                        </span>
                      </td>
                      <td data-label="Ação">
                        {isSelf ? (
                          <span className="muted small">Sua conta</span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            disabled={isUpdating}
                            onClick={() => handleRoleChange(user.id, nextRole)}
                          >
                            {user.role === 'admin' ? (
                              <ShieldOff size={16} />
                            ) : (
                              <ShieldCheck size={16} />
                            )}
                            {isUpdating
                              ? 'Salvando…'
                              : user.role === 'admin'
                                ? 'Rebaixar a usuário'
                                : 'Promover a admin'}
                          </button>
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
    </div>
  );
}
