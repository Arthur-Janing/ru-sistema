import { useEffect, useState, type CSSProperties } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <h2 style={{ fontSize: '1rem' }}>Usuários</h2>

      {error && <p className="error-text">{error}</p>}

      <div className="panel" style={{ padding: 0, overflowX: 'auto' }}>
        {loading ? (
          <p className="muted" style={{ padding: '1rem' }}>
            Carregando…
          </p>
        ) : users.length === 0 ? (
          <p className="muted" style={{ padding: '1rem' }}>
            Nenhum usuário cadastrado ainda.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ background: 'var(--color-steel)', textAlign: 'left' }}>
                <th style={cellStyle}>Nome</th>
                <th style={cellStyle}>E-mail</th>
                <th style={cellStyle}>Papel</th>
                <th style={cellStyle}>Ação</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isSelf = user.id === currentUser?.id;
                const isUpdating = updatingId === user.id;
                const nextRole: Role = user.role === 'admin' ? 'usuario' : 'admin';

                return (
                  <tr key={user.id} style={{ borderBottom: '1px solid var(--color-steel)' }}>
                    <td style={cellStyle}>{user.name}</td>
                    <td style={cellStyle}>{user.email ?? <span className="muted">—</span>}</td>
                    <td style={cellStyle}>
                      <span className={user.role === 'admin' ? 'badge badge-mustard' : 'badge'}>
                        {user.role === 'admin' ? 'Admin' : 'Usuário'}
                      </span>
                    </td>
                    <td style={cellStyle}>
                      {isSelf ? (
                        <span className="muted">Sua conta</span>
                      ) : (
                        <button
                          type="button"
                          className="btn"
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
        )}
      </div>
    </div>
  );
}

const cellStyle: CSSProperties = { padding: '0.5rem 0.75rem' };
