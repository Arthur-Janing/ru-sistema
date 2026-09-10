import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    'SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY precisam estar definidos em backend/.env'
  );
}

// Cliente com a service role key: só o backend usa este cliente.
// Ele ignora Row Level Security, então toda regra de acesso tem que
// ser aplicada aqui no backend (middleware de auth, validações etc).
//
// IMPORTANTE: nunca chamar métodos que autenticam um usuário final neste
// cliente (signInWithPassword, signUp, setSession, etc). O supabase-js
// guarda a sessão resultante em memória mesmo com persistSession: false,
// e passa a anexá-la nas próximas chamadas .from(...)/.rpc(...) feitas
// por este MESMO cliente — ou seja, todas as queries do backend passariam
// a rodar com o papel "authenticated" daquele usuário em vez de
// "service_role", quebrando o bypass de RLS silenciosamente. Para operar
// em nome de um usuário (login), use createUserAuthClient() abaixo.
export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

/**
 * Cria um cliente novo com a chave anônima, isolado do cliente privilegiado
 * acima. Usar para operações que autenticam um usuário final (ex.: login
 * via signInWithPassword) — assim a sessão do usuário fica confinada a
 * este cliente descartável e nunca contamina o cliente de service role
 * usado no resto do backend.
 */
export function createUserAuthClient() {
  if (!supabaseAnonKey) {
    throw new Error('SUPABASE_ANON_KEY precisa estar definido em backend/.env');
  }

  return createClient(supabaseUrl!, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
