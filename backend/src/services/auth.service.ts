import { createUserAuthClient, supabase } from '../lib/supabase';
import { ServiceError } from '../utils/service-error';

export interface SignupInput {
  email: string;
  password: string;
  name: string;
}

export interface SignupResult {
  id: string;
  email: string | undefined;
  name: string;
  role: 'usuario';
}

export interface LoginResult {
  access_token: string;
  expires_in: number;
  user: {
    id: string | undefined;
    email: string | undefined;
  };
}

// RF12 — cria o usuário no Supabase Auth e o perfil correspondente (papel padrão: usuario)
export async function signup({ email, password, name }: SignupInput): Promise<SignupResult> {
  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // MVP: sem fluxo de confirmação por e-mail
  });

  if (createError || !created?.user) {
    throw new ServiceError(400, createError?.message ?? 'Não foi possível criar o usuário');
  }

  const { error: profileError } = await supabase.from('profiles').insert({
    id: created.user.id,
    name,
    role: 'usuario',
  });

  if (profileError) {
    console.error('Erro ao criar profile:', profileError);
    // Evita usuário órfão (auth sem profile correspondente)
    await supabase.auth.admin.deleteUser(created.user.id);
    throw new ServiceError(500, 'Não foi possível criar o perfil do usuário');
  }

  return {
    id: created.user.id,
    email: created.user.email,
    name,
    role: 'usuario',
  };
}

// RF12 — autentica e devolve o access_token do Supabase
export async function login(email: string, password: string): Promise<LoginResult> {
  // Usa um cliente descartável com a chave anônima — nunca o cliente de
  // service role — para que a sessão deste usuário não contamine o cliente
  // privilegiado usado no resto do backend (ver lib/supabase.ts).
  const authClient = createUserAuthClient();
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });

  if (error || !data?.session) {
    throw new ServiceError(401, 'Credenciais inválidas');
  }

  return {
    access_token: data.session.access_token,
    expires_in: data.session.expires_in,
    user: {
      id: data.user?.id,
      email: data.user?.email,
    },
  };
}
