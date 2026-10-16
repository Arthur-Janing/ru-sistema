-- RF12 / RNF Segurança — o papel (admin/usuario) só muda pelo backend
-- (PATCH /auth/users/:id/role, admin-only).
-- Rodar no SQL Editor do Supabase (projeto ru-sistema)
--
-- A policy "profiles: usuário atualiza o próprio perfil" (sql/001, otimizada
-- na 005) foi criada para "cada usuário atualizar o próprio nome (não o
-- próprio papel)", mas policy de RLS filtra LINHAS, não colunas: com o
-- privilégio padrão do Supabase (UPDATE em todas as colunas para anon e
-- authenticated), qualquer conta criada pela tela "Criar conta" conseguia,
-- com a chave anônima e o próprio access_token, mandar
--   PATCH /rest/v1/profiles?id=eq.<próprio id>  {"role": "admin"}
-- direto no PostgREST e virar admin do painel. O backend não usa esse
-- caminho (fala com o banco pela service role, que ignora RLS e privilégio
-- de coluna), então nada no app muda: é a defesa em profundidade fazendo o
-- que a 001 prometia — só o nome continua editável pelo próprio usuário.
--
-- Idempotente e sem dependência de deploy: só privilégios.

revoke update on public.profiles from anon, authenticated;
grant update (name) on public.profiles to authenticated;
