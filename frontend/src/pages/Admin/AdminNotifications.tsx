import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Send, Smartphone, Trash2, TriangleAlert } from 'lucide-react';
import { ConfirmDialog } from '../../components/Dialog';
import { api, ApiError } from '../../lib/api';
import { todayISO } from '../../lib/dates';
import type {
  AdminNotification,
  AdminNotificationsResponse,
  NotificationAction,
  NotificationPriority,
} from '../../types';

const MAX_TITLE = 80;
const MAX_BODY = 500;

const emptyForm = {
  title: '',
  body: '',
  priority: 'normal' as NotificationPriority,
  action: null as NotificationAction | null,
  expiresOn: '',
};

const PRIORITY_OPTIONS: { value: NotificationPriority; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'importante', label: 'Importante' },
];

const ACTION_OPTIONS: { value: NotificationAction | null; label: string }[] = [
  { value: null, label: 'Só o app' },
  { value: 'cardapio', label: 'Cardápio' },
  { value: 'avaliar', label: 'Avaliar' },
];

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Mesmo critério da central do app (backend, listActiveNotifications): com
// "exibir até", vale até essa data; sem data, os últimos 30 dias — antes um
// aviso sem data aparecia "Em vigor" aqui para sempre, já fora do sino.
const NO_EXPIRY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

function isActive(n: AdminNotification, now: number): boolean {
  if (n.expiresAt !== null) return new Date(n.expiresAt).getTime() > now;
  return new Date(n.createdAt).getTime() >= now - NO_EXPIRY_WINDOW_MS;
}

// confirmação pendente: enviar o aviso escrito ou remover um já enviado
type Pending =
  { kind: 'send'; title: string; body: string } | { kind: 'delete'; target: AdminNotification };

// RF15 Notificações — o admin escreve um aviso e envia para todo mundo: ele
// aparece na central de avisos do app (sino no cabeçalho) e chega como
// notificação push nos aparelhos que ativaram. Autorização de verdade no
// backend (requireAdmin em POST/GET/DELETE /notifications*).
export function AdminNotifications() {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [push, setPush] = useState<AdminNotificationsResponse['push'] | null>(null);
  const [loading, setLoading] = useState(true);
  // momento da última carga — referência para "Em vigor"/"Vencido" (ler o
  // relógio durante o render deixaria o componente impuro)
  const [loadedAt, setLoadedAt] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<AdminNotificationsResponse>('/notifications/admin');
      setNotifications(data.notifications);
      setPush(data.push);
      setLoadedAt(Date.now());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os avisos');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const title = form.title.trim();
    const body = form.body.trim();
    if (!title || !body) {
      setError('Preencha o título e a mensagem.');
      return;
    }

    setPending({ kind: 'send', title, body });
  }

  async function send(title: string, body: string) {
    setSending(true);
    try {
      const created = await api.post<AdminNotification>('/notifications', {
        title,
        body,
        priority: form.priority,
        action: form.action,
        expiresOn: form.expiresOn || null,
      });
      setNotifications((list) => [created, ...list]);
      setForm(emptyForm);
      setSuccess(
        push?.enabled
          ? `Aviso enviado. Push entregue em ${created.pushSent} ${created.pushSent === 1 ? 'aparelho' : 'aparelhos'}${created.pushFailed > 0 ? `, ${created.pushFailed} com falha` : ''}.`
          : 'Aviso publicado na central de avisos do app.'
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar o aviso.');
    } finally {
      setSending(false);
      setPending(null);
    }
  }

  async function remove(n: AdminNotification) {
    setError(null);
    setSending(true);
    try {
      await api.delete(`/notifications/${n.id}`);
      setNotifications((list) => list.filter((item) => item.id !== n.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover o aviso.');
    } finally {
      setSending(false);
      setPending(null);
    }
  }

  const reach =
    push?.enabled && push.subscribers > 0
      ? ` e como notificação em ${push.subscribers} ${push.subscribers === 1 ? 'aparelho' : 'aparelhos'}`
      : '';

  return (
    <div className="split split--balanced">
      <form onSubmit={handleSubmit} className="panel panel--accent stack" noValidate>
        <div className="section-head__text">
          <h2>Enviar aviso</h2>
          <p className="muted">Aparece no sino do app para todo mundo, na hora.</p>
        </div>

        {push && (
          <p className="infoline">
            <Smartphone size={16} />
            {push.enabled
              ? `${push.subscribers} ${push.subscribers === 1 ? 'aparelho recebe' : 'aparelhos recebem'} avisos como notificação. Os demais veem no sino do app.`
              : 'Notificações no aparelho não estão configuradas no servidor — o aviso aparece só no sino do app.'}
          </p>
        )}

        <div className="field">
          <label htmlFor="notif-form-title">Título</label>
          <input
            id="notif-form-title"
            className="input"
            maxLength={MAX_TITLE}
            placeholder="Ex.: RU fechado no feriado"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
          <span className="field__count">
            {form.title.length}/{MAX_TITLE}
          </span>
        </div>

        <div className="field">
          <label htmlFor="notif-form-body">Mensagem</label>
          <textarea
            id="notif-form-body"
            className="input"
            rows={4}
            maxLength={MAX_BODY}
            value={form.body}
            placeholder="Ex.: Nesta sexta o RU abre só para o almoço, das 11h às 13h30."
            onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
          />
          <span className="field__count">
            {form.body.length}/{MAX_BODY}
          </span>
        </div>

        <div className="field">
          <label id="notif-form-priority-label">Prioridade</label>
          <div className="segmented" role="group" aria-labelledby="notif-form-priority-label">
            {PRIORITY_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={form.priority === value}
                onClick={() => setForm((f) => ({ ...f, priority: value }))}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="field__hint">
            {form.priority === 'importante'
              ? 'Ganha destaque vermelho no sino — use para fechamento, mudança de horário ou segurança.'
              : 'Aviso comum: aparece no sino sem destaque.'}
          </span>
        </div>

        <div className="field">
          <label id="notif-form-action-label">Ao tocar, abrir</label>
          <div className="segmented" role="group" aria-labelledby="notif-form-action-label">
            {ACTION_OPTIONS.map(({ value, label }) => (
              <button
                key={label}
                type="button"
                aria-pressed={form.action === value}
                onClick={() => setForm((f) => ({ ...f, action: value }))}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="field__hint">
            {form.action === 'cardapio'
              ? 'O aviso ganha o atalho “Ver cardápio”.'
              : form.action === 'avaliar'
                ? 'O aviso ganha o atalho “Avaliar refeição”.'
                : 'Sem atalho: a pessoa só lê o aviso.'}
          </span>
        </div>

        <div className="field">
          <label htmlFor="notif-form-expires">Exibir no app até (opcional)</label>
          <input
            id="notif-form-expires"
            type="date"
            className="input"
            min={todayISO()}
            value={form.expiresOn}
            onChange={(e) => setForm((f) => ({ ...f, expiresOn: e.target.value }))}
          />
          <span className="field__hint">
            Sem data, o aviso fica no sino por 30 dias ou até ser removido.
          </span>
        </div>

        {error && (
          <p className="notice notice--error">
            <TriangleAlert size={18} />
            {error}
          </p>
        )}
        {success && <p className="notice notice--success">{success}</p>}

        <button type="submit" className="btn btn-primary btn-block" disabled={sending}>
          <Send size={16} /> {sending ? 'Enviando…' : 'Enviar aviso'}
        </button>
      </form>

      <div className="stack">
        <section className="panel" aria-labelledby="notif-preview-title">
          <div className="panel-head">
            <h2 id="notif-preview-title">Prévia no sino</h2>
            <span className="muted small">como vai aparecer no app</span>
          </div>
          {form.title.trim() || form.body.trim() ? (
            <div
              className={`notif-preview notif__item notif__item--unread${form.priority === 'importante' ? ' notif__item--important' : ''}`}
              aria-live="polite"
            >
              <div className="row row--between" style={{ gap: 'var(--space-2)' }}>
                <strong>{form.title.trim() || 'Sem título'}</strong>
                {form.priority === 'importante' && (
                  <span className="badge badge-red">Importante</span>
                )}
              </div>
              <p className="notif__body">{form.body.trim() || 'Sem mensagem.'}</p>
              <div className="row row--between row--wrap" style={{ gap: 'var(--space-2)' }}>
                <span className="muted text-xs">agora · novo</span>
                {form.action && (
                  <span className="link-button notif-preview__action" aria-hidden="true">
                    {form.action === 'cardapio' ? 'Ver cardápio' : 'Avaliar refeição'}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="muted">Comece a escrever o título ou a mensagem para ver a prévia.</p>
          )}
        </section>

        <div className="panel">
          <div className="panel-head">
            <h2>Avisos enviados</h2>
            {!loading && notifications.length > 0 && (
              <span className="muted small">
                {notifications.length} {notifications.length === 1 ? 'aviso' : 'avisos'} ·{' '}
                {notifications.filter((n) => isActive(n, loadedAt)).length} em vigor
              </span>
            )}
          </div>
          {loading ? (
            <div className="stack--tight" aria-busy="true">
              <div className="skeleton" style={{ height: 64 }} />
              <div className="skeleton" style={{ height: 64 }} />
            </div>
          ) : notifications.length === 0 ? (
            <div className="empty-state">
              <Bell size={28} />
              <p>Nenhum aviso enviado ainda.</p>
            </div>
          ) : (
            <ul className="list-plain">
              {notifications.map((n) => {
                const active = isActive(n, loadedAt);
                return (
                  <li key={n.id} className="row row--between row--start">
                    <div className="stack--tight" style={{ minWidth: 0 }}>
                      <div className="row row--wrap" style={{ gap: '0.4rem' }}>
                        <strong>{n.title}</strong>
                        {n.priority === 'importante' && (
                          <span className="badge badge--solid badge-red">Importante</span>
                        )}
                        <span className={active ? 'badge badge-green' : 'badge'}>
                          {active ? 'Em vigor' : 'Vencido'}
                        </span>
                      </div>
                      <p className="notif__body muted">{n.body}</p>
                      <p className="muted text-xs">
                        {formatDateTime(n.createdAt)}
                        {n.createdByName && ` · por ${n.createdByName}`}
                        {n.expiresAt && ` · até ${formatDateTime(n.expiresAt)}`}
                        {(n.pushSent > 0 || n.pushFailed > 0) &&
                          ` · push: ${n.pushSent} entregue${n.pushSent === 1 ? '' : 's'}${n.pushFailed > 0 ? `, ${n.pushFailed} com falha` : ''}`}
                      </p>
                    </div>
                    <button
                      className="btn btn-danger btn-sm btn-icon"
                      onClick={() => setPending({ kind: 'delete', target: n })}
                      aria-label={`Remover aviso "${n.title}"`}
                      type="button"
                    >
                      <Trash2 size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pending?.kind === 'send'}
        title="Enviar aviso para todos?"
        confirmLabel="Enviar para todos"
        busy={sending}
        onConfirm={() => pending?.kind === 'send' && send(pending.title, pending.body)}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === 'send' && (
          <>
            <p>
              <strong>{pending.title}</strong>
            </p>
            <p className="muted">{pending.body}</p>
            <p>O aviso aparece no app{reach}.</p>
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={pending?.kind === 'delete'}
        title="Remover aviso?"
        confirmLabel="Remover"
        danger
        busy={sending}
        onConfirm={() => pending?.kind === 'delete' && remove(pending.target)}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === 'delete' && (
          <p>
            “{pending.target.title}” sai da central de avisos do app. Notificações já entregues nos
            aparelhos não são apagadas.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
