// Cliente HTTP para a API em backend/. O frontend nunca fala direto com o
// Supabase (nem com a chave anônima) — toda leitura/escrita passa por aqui,
// que por sua vez chama a API Express (ver docs/visao-geral.md).

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3333';

const TOKEN_KEY = 'ru_sistema_access_token';
const REFRESH_TOKEN_KEY = 'ru_sistema_refresh_token';

// Disparado em window quando a sessão não pôde ser renovada (refresh_token
// vencido/revogado): o AuthProvider escuta e desloga com aviso, em vez de
// cada tela mostrar "Token inválido ou expirado" e o painel seguir aberto.
export const SESSION_EXPIRED_EVENT = 'ru-sistema:session-expired';
export const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre novamente.';

export function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setRefreshToken(token: string | null) {
  if (token) {
    localStorage.setItem(REFRESH_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }
}

export function clearSession() {
  setAccessToken(null);
  setRefreshToken(null);
}

/**
 * "Sair" de verdade (RF12): apaga os tokens deste navegador na hora e pede ao
 * backend que encerre a sessão no Supabase (POST /auth/logout). Antes só os
 * tokens locais sumiam, e o refresh_token continuava valendo no servidor para
 * sempre. Se o access_token já venceu, renova uma vez só para conseguir
 * encerrar (sem guardar a sessão nova). Sem rede, os tokens já saíram daqui.
 */
export async function endSession(): Promise<void> {
  const accessToken = getAccessToken();
  const refreshToken = getRefreshToken();
  clearSession();
  if (!accessToken) return;

  const logoutWith = (token: string) =>
    fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });

  try {
    const res = await logoutWith(accessToken);
    if (res.status !== 401 || !refreshToken) return;

    const refreshed = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (refreshed.ok) {
      const session = (await refreshed.json()) as RefreshResponse;
      await logoutWith(session.access_token);
    }
  } catch {
    // sem rede: a sessão cai quando o refresh_token vencer ou for revogado
  }
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean; // envia o Bearer token quando disponível (padrão: true)
}

interface RefreshResponse {
  access_token: string;
  refresh_token: string;
}

// Uma renovação por vez: várias requisições que falham juntas com 401
// (dashboard carregando 2–3 coisas) compartilham a mesma chamada, senão a
// segunda usaria um refresh_token que a primeira acabou de invalidar.
let refreshInFlight: Promise<boolean> | null = null;

/**
 * Tenta renovar a sessão com o refresh_token guardado. Devolve true se há um
 * access_token novo para repetir a requisição. Se a renovação falhar de vez
 * (401 — token vencido/revogado), limpa a sessão e avisa o AuthProvider;
 * falha de rede/503 só devolve false (o token pode voltar a valer).
 */
async function refreshSession(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  refreshInFlight ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (res.ok) {
        const session = (await res.json()) as RefreshResponse;
        setAccessToken(session.access_token);
        setRefreshToken(session.refresh_token);
        return true;
      }

      if (res.status === 401 || res.status === 400) {
        clearSession();
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      return false;
    } catch {
      return false; // sem rede: mantém os tokens, tenta de novo depois
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function authHeaders(): Record<string, string> {
  const token = getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * fetch com Bearer token que, num 401, renova a sessão uma vez e repete a
 * requisição. Só para requisições autenticadas: as públicas (auth: false)
 * nunca mandam token, então um 401 delas não é sessão vencida.
 */
async function fetchWithAuth(input: string, init: RequestInit): Promise<Response> {
  const hadToken = getAccessToken() !== null;
  const res = await fetch(input, { ...init, headers: { ...init.headers, ...authHeaders() } });

  if (res.status !== 401 || !hadToken) return res;

  const refreshed = await refreshSession();
  if (!refreshed) return res;

  return fetch(input, { ...init, headers: { ...init.headers, ...authHeaders() } });
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) return fallback;

  const payload = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof payload?.error === 'string' && payload.error ? payload.error : fallback;
}

async function request<T>(
  path: string,
  { method = 'GET', body, auth = true }: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const init: RequestInit = {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };

  const res = auth
    ? await fetchWithAuth(`${API_URL}${path}`, init)
    : await fetch(`${API_URL}${path}`, init);

  if (!res.ok) {
    throw new ApiError(
      await errorMessage(res, `Erro ${res.status} ao acessar ${path}`),
      res.status
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : null;

  return payload as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  // body opcional: ex. DELETE /notifications/push/subscriptions identifica o
  // aparelho pelo endpoint no corpo
  delete: <T>(path: string, options?: Omit<RequestOptions, 'method'>) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};

/**
 * Baixa um arquivo autenticado (ex.: RF13 exportação de CSV) e dispara o
 * download no navegador. Não passa por request<T>() porque a resposta não é
 * JSON, mas renova a sessão num 401 do mesmo jeito. truncated: o backend
 * cortou o arquivo no teto de linhas (cabeçalho X-Truncated).
 */
export async function downloadAuthenticated(
  path: string,
  filename: string
): Promise<{ truncated: boolean }> {
  const res = await fetchWithAuth(`${API_URL}${path}`, {});

  if (!res.ok) {
    throw new ApiError(await errorMessage(res, `Erro ${res.status} ao baixar ${path}`), res.status);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // revogar no mesmo instante do clique cancela o download em alguns
  // navegadores (Safari/iOS, Firefox antigo): libera a memória depois
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { truncated: res.headers.get('X-Truncated') === 'true' };
}
