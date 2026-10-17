import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  api,
  ApiError,
  clearSession,
  endSession,
  getAccessToken,
  SESSION_EXPIRED_EVENT,
  SESSION_EXPIRED_MESSAGE,
  setAccessToken,
  setRefreshToken,
} from '../lib/api';
import { IDLE_LOGOUT_MESSAGE, isIdle, markActivity, readLastActivity } from '../lib/idle';
import type { Profile } from '../types';

interface LoginResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  user: { id: string; email?: string };
}

interface AuthContextValue {
  user: Profile | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<Profile>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// grava a atividade no máximo uma vez por minuto (cada clique não vira escrita)
const ACTIVITY_WRITE_EVERY_MS = 60_000;
// de quanto em quanto tempo confere a inatividade com a aba aberta
const IDLE_CHECK_EVERY_MS = 60_000;

// RF12 — Gerenciamento de Usuários: login real via Supabase Auth (proxied
// pela API), guarda o access_token e carrega o papel (admin/usuario) a
// partir de /auth/me. Nunca senha fixa, nunca lógica de papel só no frontend.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getAccessToken();

    if (!token) {
      setLoading(false);
      return;
    }

    // voltou depois de 8 h sem uso (navegador fechado à noite): encerra a
    // sessão no servidor antes de abrir o painel
    if (isIdle()) {
      void endSession();
      setError(IDLE_LOGOUT_MESSAGE);
      setLoading(false);
      return;
    }
    if (readLastActivity() === null) markActivity();

    api
      .get<Profile>('/auth/me')
      .then(setUser)
      .catch((err) => {
        // Só limpa a sessão local quando o backend diz que o token não vale
        // (401 expirado/inválido, 403 sem perfil). Falha de rede ou 503
        // (Supabase fora do ar) não é motivo pra deslogar: o token continua
        // válido e volta a funcionar quando o serviço voltar.
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearSession();
        }
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  // O cliente HTTP (lib/api.ts) renova o access_token sozinho; quando nem o
  // refresh_token vale mais, ele avisa por aqui e a sessão termina com uma
  // mensagem clara, em vez de o painel ficar aberto dando erro em cada ação.
  useEffect(() => {
    function handleExpired() {
      setUser(null);
      setError(SESSION_EXPIRED_MESSAGE);
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpired);
  }, []);

  // Sessão aberta: clique ou tecla conta como uso; parada há mais de 8 h
  // (conferido a cada minuto e quando a aba volta a aparecer), encerra.
  useEffect(() => {
    if (!user) return;

    let lastWrite = 0;
    function onActivity() {
      const now = Date.now();
      if (now - lastWrite < ACTIVITY_WRITE_EVERY_MS) return;
      lastWrite = now;
      markActivity(now);
    }
    function checkIdle() {
      if (!isIdle()) return;
      void endSession();
      setUser(null);
      setError(IDLE_LOGOUT_MESSAGE);
    }

    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('keydown', onActivity);
    document.addEventListener('visibilitychange', checkIdle);
    const timer = setInterval(checkIdle, IDLE_CHECK_EVERY_MS);
    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      document.removeEventListener('visibilitychange', checkIdle);
      clearInterval(timer);
    };
  }, [user]);

  const login = useCallback(async (email: string, password: string) => {
    setError(null);

    try {
      const session = await api.post<LoginResponse>(
        '/auth/login',
        { email, password },
        { auth: false }
      );
      setAccessToken(session.access_token);
      setRefreshToken(session.refresh_token ?? null);
      markActivity();
      const profile = await api.get<Profile>('/auth/me');
      setUser(profile);
      return profile;
    } catch (err) {
      clearSession();
      setUser(null);
      const message =
        err instanceof ApiError ? err.message : 'Não foi possível entrar. Tente novamente.';
      setError(message);
      throw err;
    }
  }, []);

  // "Sair": os tokens saem deste navegador na hora e a sessão é encerrada no
  // servidor em seguida (lib/api.ts, endSession)
  const logout = useCallback(() => {
    void endSession();
    setUser(null);
    setError(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, error, login, logout }),
    [user, loading, error, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth precisa ser usado dentro de <AuthProvider>');
  }
  return ctx;
}
