import { createUserAuthClient, supabase } from '../lib/supabase';
import { AdminPermission, effectivePermissions, UserRole } from '../types/profile';
import { CHECK_VIOLATION, INVALID_ID, ServiceError } from '../utils/service-error';
import { recordAudit } from './audit.service';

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

// Para onde os links dos e-mails do Supabase Auth (redefinição de senha e
// convite) levam — precisa estar em Authentication > URL Configuration >
// Redirect URLs no painel do Supabase.
function frontendUrl() {
  return process.env.FRONTEND_URL ?? 'http://localhost:5173';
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

// RF12 — encerra sessões no Supabase Auth a partir do access_token de uma
// delas: 'local' = só esta, 'others' = todas menos esta, 'global' = todas.
// Antes, "Sair" só apagava os tokens do navegador e o refresh_token
// continuava valendo no servidor para sempre — quem tivesse copiado o token
// seguia entrando. Usa a API administrativa (POST /logout com o token da
// sessão), que não mexe na sessão do cliente de service role.
export async function revokeSessions(
  accessToken: string,
  scope: 'local' | 'others' | 'global'
): Promise<void> {
  const { error } = await supabase.auth.admin.signOut(accessToken, scope);
  if (error) console.error(`Erro ao encerrar sessões (${scope}):`, error);
}

// RF12 — dispara o e-mail de redefinição de senha do Supabase Auth. Nunca
// revela se o e-mail existe ou não (evita enumeração de contas): o controller
// sempre responde com a mesma mensagem genérica, dando erro ou não aqui.
export async function forgotPassword(email: string): Promise<void> {
  const authClient = createUserAuthClient();

  const { error } = await authClient.auth.resetPasswordForEmail(email, {
    redirectTo: frontendUrl(),
  });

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

// vale para o link de redefinição e para o de convite: nos dois casos
// "Esqueci minha senha" manda um link novo (e ativa o convite pendente)
const LINK_EXPIRED_MESSAGE = 'Este link não vale mais. Peça um novo em "Esqueci minha senha".';

// RF12 — define a senha a partir do access_token que o Supabase manda no link
// do e-mail: o de redefinição (ver forgotPassword acima) e o de convite (ver
// inviteUser abaixo). O frontend nunca fala com o Supabase direto: ele só
// extrai o token da URL de retorno e manda pra cá, que valida o token (igual
// ao middleware requireAuth) e troca a senha com a service role key.
export async function resetPassword(accessToken: string, newPassword: string): Promise<void> {
  const { data, error } = await supabase.auth.getUser(accessToken);

  if (error || !data?.user) {
    throw new ServiceError(401, LINK_EXPIRED_MESSAGE);
  }

  // O link do e-mail abre uma sessão "otp"; a sessão do painel (login por
  // senha, renovada sozinha pelo refresh_token) é "password". Sem esta
  // checagem, qualquer access_token do painel servia aqui e trocava a senha
  // sem a senha atual — justamente o que POST /auth/change-password exige
  // para um aparelho destravado não virar troca de senha.
  if (sessionAuthMethods(accessToken).includes('password')) {
    throw new ServiceError(401, LINK_EXPIRED_MESSAGE);
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(data.user.id, {
    password: newPassword,
  });

  if (updateError) {
    console.error('Erro ao redefinir senha:', updateError);
    throw new ServiceError(500, 'Não foi possível redefinir a senha');
  }

  // senha nova = toda sessão aberta com a antiga cai (inclusive a do link):
  // é o caminho de quem perdeu o controle da conta
  await revokeSessions(accessToken, 'global');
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
  newPassword: string,
  accessToken: string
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

  // encerra as outras sessões (outros aparelhos e a que a conferência da
  // senha atual acabou de abrir); a deste painel continua
  await revokeSessions(accessToken, 'others');
}

export interface UserWithProfile {
  id: string;
  email: string | undefined;
  name: string;
  role: UserRole;
  // convidado que ainda não abriu o link do e-mail
  invitePending: boolean;
  // abas efetivas (admin = todas, nutricionista = as liberadas, usuario = nenhuma)
  permissions: AdminPermission[];
  // super admin (sql/023): a tela Usuários não deixa mudar o papel dele
  isSuperAdmin: boolean;
}

interface AuthUserSummary {
  id: string;
  email?: string;
  email_confirmed_at?: string | null;
}

function toUserWithProfile(
  profile: {
    id: string;
    name: string;
    role: string;
    permissions?: unknown;
    is_super_admin?: boolean | null;
  },
  authUser: { email?: string; email_confirmed_at?: string | null } | null | undefined
): UserWithProfile {
  const role = profile.role as UserRole;
  return {
    id: profile.id,
    email: authUser?.email,
    name: profile.name,
    role,
    invitePending: !authUser?.email_confirmed_at,
    permissions: effectivePermissions(role, profile.permissions),
    isSuperAdmin: role === 'admin' && profile.is_super_admin === true,
  };
}

// Usuários do Supabase Auth. MVP: uma única página (perPage alto) —
// suficiente para a escala de um RU de uma unidade.
async function listAuthUsers(failure: string): Promise<AuthUserSummary[]> {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });

  if (error) {
    console.error('Erro ao listar usuários (auth):', error);
    throw new ServiceError(500, failure);
  }

  return data.users;
}

// RF12 — lista usuários (auth.users + profiles mesclados por id) para a tela
// de gerenciamento de usuários no Admin.
export async function listUsersWithProfiles(): Promise<UserWithProfile[]> {
  const authUsers = await listAuthUsers('Não foi possível listar os usuários');

  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('id, name, role, permissions, is_super_admin');

  if (profilesError) {
    console.error('Erro ao listar perfis:', profilesError);
    throw new ServiceError(500, 'Não foi possível listar os usuários');
  }

  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

  return authUsers
    .map((authUser) => {
      const profile = profileById.get(authUser.id);
      if (!profile) return null; // auth sem profile — não deveria acontecer, ver inviteUser()
      return toUserWithProfile(profile, authUser);
    })
    .filter((u): u is UserWithProfile => u !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface InviteInput {
  email: string;
  name: string;
  role: UserRole;
}

// RF12 — contas só por convite (decisão do projeto, 10/2026): o cadastro
// público aceitava qualquer e-mail sem confirmar que era de quem cadastrava,
// e alguém podia se passar por uma pessoa da CIAE e pedir promoção. O
// convite vai para o e-mail; só quem tem acesso a ele define a senha (pelo
// link, que cai em POST /auth/reset-password) e o e-mail fica confirmado.
// Reenviar o convite de quem ainda não aceitou é chamar de novo: o Supabase
// manda outro link e o perfil é atualizado (nome e papel).
export async function inviteUser(input: InviteInput, actorId: string): Promise<UserWithProfile> {
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(input.email, {
    redirectTo: frontendUrl(),
    data: { name: input.name },
  });

  if (error || !data?.user) {
    if (error?.code === 'email_exists') {
      throw new ServiceError(
        409,
        'Já existe uma conta ativa com esse e-mail. Se a pessoa ainda não tem senha, ela cria uma em "Esqueci minha senha", na tela de login.'
      );
    }
    if (error?.status === 429 || error?.code === 'over_email_send_rate_limit') {
      throw new ServiceError(
        429,
        'O limite de e-mails do Supabase foi atingido. Tente de novo mais tarde.'
      );
    }
    if (error?.code === 'email_address_invalid' || error?.code === 'validation_failed') {
      throw new ServiceError(400, 'E-mail inválido.');
    }
    // sem SMTP próprio, o Supabase só manda e-mail para quem é da equipe do
    // projeto no painel dele (ver docs/checklist-deploy.md, seção 11)
    if (error?.code === 'email_address_not_authorized') {
      throw new ServiceError(
        503,
        'O envio de e-mails do Supabase ainda está no modo de teste e só aceita endereços da equipe do projeto. Configure um SMTP próprio no Supabase para convidar outras pessoas.'
      );
    }
    console.error('Erro ao enviar convite:', error);
    throw new ServiceError(500, 'Não foi possível enviar o convite');
  }

  const invited = data.user;
  const { error: profileError } = await supabase
    .from('profiles')
    .upsert({ id: invited.id, name: input.name, role: input.role }, { onConflict: 'id' });

  if (profileError) {
    console.error('Erro ao criar perfil do convidado:', profileError);
    // convite sem perfil não entra no painel: desfaz enquanto não foi aceito
    if (!invited.email_confirmed_at) await supabase.auth.admin.deleteUser(invited.id);
    throw new ServiceError(500, 'Não foi possível criar o perfil do convidado');
  }

  await recordAudit(actorId, 'convite_enviado', invited.id, {
    email: invited.email,
    role: input.role,
  });

  return {
    id: invited.id,
    email: invited.email,
    name: input.name,
    role: input.role,
    invitePending: !invited.email_confirmed_at,
    // convite novo de nutricionista nasce sem abas: o admin marca na lista
    permissions: effectivePermissions(input.role, []),
    // super admin só se marca por SQL (sql/023)
    isSuperAdmin: false,
  };
}

// RF12 — cancela um convite que ainda não foi aceito (e-mail digitado errado,
// pessoa que não vai mais precisar): apaga a conta pendente, e o link do
// e-mail deixa de valer. Conta já ativada não sai por aqui — para tirar o
// acesso, rebaixa-se a conta para usuário.
export async function cancelInvite(id: string, actorId: string): Promise<void> {
  const { data, error } = await supabase.auth.admin.getUserById(id);

  if (error || !data?.user) {
    const status = error?.status ?? 404;
    if (status >= 400 && status < 500) throw new ServiceError(404, 'Convite não encontrado');
    console.error('Erro ao carregar convite:', error);
    throw new ServiceError(500, 'Não foi possível cancelar o convite');
  }

  if (data.user.email_confirmed_at) {
    throw new ServiceError(
      409,
      'Esta pessoa já aceitou o convite. Para tirar o acesso, rebaixe a conta para usuário.'
    );
  }

  const { error: deleteError } = await supabase.auth.admin.deleteUser(id);

  if (deleteError) {
    console.error('Erro ao cancelar convite:', deleteError);
    throw new ServiceError(500, 'Não foi possível cancelar o convite');
  }

  await recordAudit(actorId, 'convite_cancelado', id, { email: data.user.email });
}

// RF12 — troca o papel (admin/nutricionista/usuario) em profiles. Chamado só
// por rotas admin-only (requireAuth + requireAdmin, ver middleware/auth.ts);
// usa o cliente de service role, já que anon/authenticated não têm nenhum
// privilégio nas tabelas (ver sql/020 e sql/021).
export async function updateUserRole(
  id: string,
  role: UserRole,
  actorId: string
): Promise<UserWithProfile> {
  // Sempre resta pelo menos um admin: o controller já impede alterar o
  // próprio papel, mas dois admins poderiam rebaixar um ao outro e ninguém
  // mais conseguiria entrar no painel (o papel só muda por aqui).
  if (role !== 'admin') {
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
    // convidado que ainda não aceitou não entra no painel: não conta
    const confirmed = new Set(
      (await listAuthUsers('Não foi possível atualizar o papel do usuário'))
        .filter((u) => u.email_confirmed_at)
        .map((u) => u.id)
    );
    const othersCount = list.filter((a) => a.id !== id && confirmed.has(a.id)).length;

    if (isTargetAdmin && othersCount === 0) {
      throw new ServiceError(
        409,
        'Este é o único admin ativo do sistema. Promova outra pessoa antes de mudar o papel dele.'
      );
    }
  }

  const { data: profile, error } = await supabase
    .from('profiles')
    .update({ role })
    .eq('id', id)
    .select('id, name, role, permissions, is_super_admin')
    .maybeSingle();

  if (error) {
    if (error.code === INVALID_ID) throw new ServiceError(404, 'Usuário não encontrado');
    // profiles_super_admin_is_admin_check (sql/023): super admin é sempre
    // admin, e a marcação só sai por SQL — nenhum admin rebaixa outro aqui
    if (error.code === CHECK_VIOLATION) {
      throw new ServiceError(
        409,
        'Esta conta é de super admin e não pode deixar de ser admin pelo painel.'
      );
    }
    console.error('Erro ao atualizar papel do usuário:', error);
    throw new ServiceError(500, 'Não foi possível atualizar o papel do usuário');
  }

  if (!profile) {
    throw new ServiceError(404, 'Usuário não encontrado');
  }

  await recordAudit(actorId, 'papel_alterado', id, { role });

  return toUserWithProfile(
    profile,
    await authUserOf(id, 'Não foi possível atualizar o papel do usuário')
  );
}

async function authUserOf(id: string, failMessage: string) {
  const { data, error } = await supabase.auth.admin.getUserById(id);

  if (error) {
    console.error('Erro ao buscar e-mail do usuário:', error);
    throw new ServiceError(500, failMessage);
  }

  return data.user;
}

// RF12 — define quais abas do painel a nutricionista pode usar. Só vale para
// o papel nutricionista: admin tem todas e usuario nenhuma, então gravar
// abas neles daria a impressão de um controle que não existe.
export async function updateUserPermissions(
  id: string,
  permissions: AdminPermission[],
  actorId: string
): Promise<UserWithProfile> {
  const failMessage = 'Não foi possível atualizar as abas liberadas';

  const { data: current, error: currentError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', id)
    .maybeSingle();

  if (currentError) {
    if (currentError.code === INVALID_ID) throw new ServiceError(404, 'Usuário não encontrado');
    console.error('Erro ao buscar perfil:', currentError);
    throw new ServiceError(500, failMessage);
  }

  if (!current) {
    throw new ServiceError(404, 'Usuário não encontrado');
  }

  if (current.role !== 'nutricionista') {
    throw new ServiceError(409, 'Só a nutricionista tem abas configuráveis');
  }

  const { data: profile, error } = await supabase
    .from('profiles')
    .update({ permissions })
    .eq('id', id)
    .eq('role', 'nutricionista')
    .select('id, name, role, permissions, is_super_admin')
    .maybeSingle();

  if (error) {
    console.error('Erro ao atualizar abas liberadas:', error);
    throw new ServiceError(500, failMessage);
  }

  if (!profile) {
    // papel mudou entre a leitura e a gravação
    throw new ServiceError(409, 'Só a nutricionista tem abas configuráveis');
  }

  await recordAudit(actorId, 'abas_alteradas', id, { permissions });

  return toUserWithProfile(profile, await authUserOf(id, failMessage));
}

export interface Assignee {
  id: string;
  name: string;
}

// RF08 — quem pode ser responsável por uma denúncia: admins e nutricionistas
// com a aba Denúncias (mesma regra da RPC update_report, sql/022).
export async function listAssignees(): Promise<Assignee[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, role, permissions, is_super_admin')
    .in('role', ['admin', 'nutricionista']);

  if (error) {
    console.error('Erro ao listar responsáveis:', error);
    throw new ServiceError(500, 'Não foi possível listar os responsáveis');
  }

  return (data ?? [])
    .filter((p) => effectivePermissions(p.role as UserRole, p.permissions).includes('denuncias'))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
