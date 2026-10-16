import { createUserAuthClient, supabase } from '../lib/supabase';
import { UserRole } from '../types/profile';
import { INVALID_ID, ServiceError } from '../utils/service-error';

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
  // renova o access_token quando ele vence (POST /auth/refresh)
  refresh_token: string;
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
    // e-mail já cadastrado é o caso comum na tela de criar conta: resposta
    // própria (409, em português) em vez da mensagem em inglês do Supabase
    if (createError?.code === 'email_exists') {
      throw new ServiceError(
        409,
        'Já existe uma conta com esse e-mail. Tente entrar ou redefinir a senha.'
      );
    }
    if (createError?.code === 'weak_password') {
      throw new ServiceError(
        400,
        'Senha fraca demais. Use pelo menos 8 caracteres, misturando letras e números.'
      );
    }
    if (
      createError?.code === 'email_address_invalid' ||
      createError?.code === 'validation_failed'
    ) {
      throw new ServiceError(400, 'E-mail inválido.');
    }
    console.error('Erro ao criar usuário (auth):', createError);
    throw new ServiceError(
      400,
      'Não foi possível criar a conta. Confira o e-mail e tente novamente.'
    );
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

  if (error) {
    // Só erro 4xx do Auth é "credencial inválida" (senha errada, e-mail não
    // confirmado, usuário bloqueado). Rate limit do Supabase (429) e falha de
    // infraestrutura (projeto pausado, 5xx, sem rede — status ausente/0) NÃO
    // podem virar 401, senão o usuário acha que errou a senha quando o
    // problema é o serviço fora do ar.
    const status = error.status ?? 0;

    if (status === 429) {
      throw new ServiceError(429, 'Muitas tentativas. Tente novamente em alguns minutos.');
    }

    if (status >= 400 && status < 500) {
      throw new ServiceError(401, 'Credenciais inválidas');
    }

    console.error('Serviço de autenticação indisponível:', error);
    throw new ServiceError(
      503,
      'Serviço de autenticação indisponível no momento. Tente novamente em instantes.'
    );
  }

  if (!data?.session) {
    throw new ServiceError(401, 'Credenciais inválidas');
  }

  return {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    expires_in: data.session.expires_in,
    user: {
      id: data.user?.id,
      email: data.user?.email,
    },
  };
}

// RF12 — troca o refresh_token por uma sessão nova. O Supabase invalida o
// refresh_token usado e devolve outro, por isso o frontend precisa guardar o
// que vier aqui. Mesmo cliente descartável do login (ver lib/supabase.ts).
export async function refreshSession(refreshToken: string): Promise<LoginResult> {
  const authClient = createUserAuthClient();
  const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });

  if (error) {
    const status = error.status ?? 0;

    if (status >= 400 && status < 500 && status !== 429) {
      // refresh_token vencido, já usado ou revogado: a sessão acabou de vez
      throw new ServiceError(401, 'Sessão expirada. Entre novamente.');
    }

    console.error('Serviço de autenticação indisponível (refresh):', error);
    throw new ServiceError(
      503,
      'Serviço de autenticação indisponível no momento. Tente novamente em instantes.'
    );
  }

  if (!data?.session) {
    throw new ServiceError(401, 'Sessão expirada. Entre novamente.');
  }

  return {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    expires_in: data.session.expires_in,
    user: {
      id: data.user?.id,
      email: data.user?.email,
    },
  };
}

// RF12 — dispara o e-mail de redefinição de senha do Supabase Auth. Nunca
// revela se o e-mail existe ou não (evita enumeração de contas): o controller
// sempre responde com a mesma mensagem genérica, dando erro ou não aqui.
export async function forgotPassword(email: string): Promise<void> {
  const authClient = createUserAuthClient();
  const redirectTo = process.env.FRONTEND_URL ?? 'http://localhost:5173';

  const { error } = await authClient.auth.resetPasswordForEmail(email, { redirectTo });

  if (error) {
    // Logado só para diagnóstico interno — nunca repassado ao cliente.
    console.error('Erro ao solicitar redefinição de senha:', error);
  }
}

// Métodos de autenticação da sessão (claim "amr" do JWT do Supabase Auth:
// [{ method: 'password' | 'otp' | ... }]). Só lido depois de getUser() ter
// validado o token no Supabase; token que não decodifica devolve [].
export function sessionAuthMethods(accessToken: string): string[] {
  try {
    const payload = JSON.parse(
      Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8')
    ) as { amr?: unknown };
    if (!Array.isArray(payload.amr)) return [];
    return payload.amr
      .map((entry: unknown) =>
        typeof entry === 'string' ? entry : (entry as { method?: unknown } | null)?.method
      )
      .filter((method): method is string => typeof method === 'string');
  } catch {
    return [];
  }
}

// RF12 — troca a senha a partir do access_token de recuperação que o
// Supabase manda no link do e-mail (ver forgotPassword acima). O frontend
// nunca fala com o Supabase direto: ele só extrai o token da URL de retorno
// e manda pra cá, que valida o token (igual ao middleware requireAuth) e
// troca a senha com a service role key.
export async function resetPassword(accessToken: string, newPassword: string): Promise<void> {
  const { data, error } = await supabase.auth.getUser(accessToken);

  if (error || !data?.user) {
    throw new ServiceError(401, 'Link de redefinição inválido ou expirado');
  }

  // O link do e-mail abre uma sessão "otp"; a sessão do painel (login por
  // senha, renovada sozinha pelo refresh_token) é "password". Sem esta
  // checagem, qualquer access_token do painel servia aqui e trocava a senha
  // sem a senha atual — justamente o que POST /auth/change-password exige
  // para um aparelho destravado não virar troca de senha.
  if (sessionAuthMethods(accessToken).includes('password')) {
    throw new ServiceError(401, 'Link de redefinição inválido ou expirado');
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(data.user.id, {
    password: newPassword,
  });

  if (updateError) {
    console.error('Erro ao redefinir senha:', updateError);
    throw new ServiceError(500, 'Não foi possível redefinir a senha');
  }
}

// RF12 — troca a senha do próprio usuário logado, dentro do painel. Exige a
// senha atual: a sessão do painel se renova sozinha por tempo indeterminado
// (refresh_token), então um aparelho destravado não pode virar troca de senha
// sem que a pessoa prove que sabe a senha de hoje. A conferência usa o mesmo
// cliente descartável do login (ver lib/supabase.ts); a troca em si usa a
// service role, como na redefinição por e-mail.
export async function changePassword(
  user: { id: string; email: string | undefined },
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!user.email) {
    throw new ServiceError(400, 'Esta conta não tem e-mail cadastrado');
  }

  const authClient = createUserAuthClient();
  const { error: signInError } = await authClient.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });

  if (signInError) {
    const status = signInError.status ?? 0;

    if (status === 429) {
      throw new ServiceError(429, 'Muitas tentativas. Tente novamente em alguns minutos.');
    }
    if (status >= 400 && status < 500) {
      throw new ServiceError(400, 'Senha atual incorreta');
    }

    console.error('Serviço de autenticação indisponível (troca de senha):', signInError);
    throw new ServiceError(
      503,
      'Serviço de autenticação indisponível no momento. Tente novamente em instantes.'
    );
  }

  const { error } = await supabase.auth.admin.updateUserById(user.id, { password: newPassword });

  if (error) {
    console.error('Erro ao alterar senha:', error);
    throw new ServiceError(500, 'Não foi possível alterar a senha');
  }
}

export interface UserWithProfile {
  id: string;
  email: string | undefined;
  name: string;
  role: UserRole;
}

// RF12 — lista usuários (auth.users + profiles mesclados por id) para a tela
// de gerenciamento de usuários no Admin. MVP: uma única página (perPage alto)
// — suficiente para a escala de um RU de uma unidade; paginação real fica
// para quando o volume de usuários justificar.
export async function listUsersWithProfiles(): Promise<UserWithProfile[]> {
  const { data: authData, error: authError } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });

  if (authError) {
    console.error('Erro ao listar usuários (auth):', authError);
    throw new ServiceError(500, 'Não foi possível listar os usuários');
  }

  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('id, name, role');

  if (profilesError) {
    console.error('Erro ao listar perfis:', profilesError);
    throw new ServiceError(500, 'Não foi possível listar os usuários');
  }

  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

  return authData.users
    .map((authUser) => {
      const profile = profileById.get(authUser.id);
      if (!profile) return null; // usuário órfão (auth sem profile) — não deveria acontecer, ver signup()
      return {
        id: authUser.id,
        email: authUser.email,
        name: profile.name,
        role: profile.role as UserRole,
      };
    })
    .filter((u): u is UserWithProfile => u !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// RF12 — promove/rebaixa um usuário (troca o papel em profiles). Chamado só
// por rotas admin-only (requireAuth + requireAdmin, ver middleware/auth.ts);
// usa o cliente de service role, que ignora a policy de RLS que impede um
// usuário comum de alterar o próprio papel (ver sql/001_create_profiles.sql).
export async function updateUserRole(id: string, role: UserRole): Promise<UserWithProfile> {
  // Sempre resta pelo menos um admin: o controller já impede alterar o
  // próprio papel, mas dois admins poderiam rebaixar um ao outro e ninguém
  // mais conseguiria entrar no painel (o papel só muda por aqui).
  if (role === 'usuario') {
    const { data: admins, error: adminsError } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'admin');

    if (adminsError) {
      console.error('Erro ao contar admins:', adminsError);
      throw new ServiceError(500, 'Não foi possível atualizar o papel do usuário');
    }

    const list = admins ?? [];
    const isTargetAdmin = list.some((a) => a.id === id);
    const othersCount = list.filter((a) => a.id !== id).length;

    if (isTargetAdmin && othersCount === 0) {
      throw new ServiceError(
        409,
        'Este é o único admin do sistema. Promova outra pessoa antes de rebaixá-lo.'
      );
    }
  }

  const { data: profile, error } = await supabase
    .from('profiles')
    .update({ role })
    .eq('id', id)
    .select('id, name, role')
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Usuário não encontrado');
    console.error('Erro ao atualizar papel do usuário:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o papel do usuário');
  }

  if (!profile) {
    throw new ServiceError(404, 'Usuário não encontrado');
  }

  const { data: authUser, error: authError } = await supabase.auth.admin.getUserById(id);

  if (authError) {
    console.error('Erro ao buscar e-mail do usuário:', authError);
    throw new ServiceError(500, 'Não foi possível atualizar o papel do usuário');
  }

  return {
    id: profile.id,
    email: authUser.user?.email,
    name: profile.name,
    role: profile.role as UserRole,
  };
}
