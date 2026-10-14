# Migrations SQL

Scripts para rodar no SQL Editor do Supabase (projeto ru-sistema), **na ordem
numérica dos arquivos**. Cada arquivo é uma migration imutável — depois de
aplicada em algum ambiente (mesmo que só o de desenvolvimento), não editar o
arquivo: crie uma nova migration numerada para alterar o schema.

## Ordem

| Arquivo                               | O que cria                                                                                                                                                                                                                                                                    | RF relacionado              |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `001_create_profiles.sql`             | tabela `profiles` (papéis admin/usuario) + RLS                                                                                                                                                                                                                                | RF12                        |
| `002_create_menu_entries.sql`         | tabela `menu_entries` (`unique(date, meal)`) + RLS                                                                                                                                                                                                                            | RF01–RF04                   |
| `003_create_reviews.sql`              | tabela `reviews` + RLS (substituída pela 007)                                                                                                                                                                                                                                 | RF05–RF09, RF11, RF13, RF14 |
| `004_add_fk_indexes.sql`              | índices de cobertura para as FKs de `menu_entries`/`reviews`                                                                                                                                                                                                                  | RNF Desempenho              |
| `005_optimize_profiles_rls.sql`       | otimiza as policies de `profiles` (`(select auth.uid())`)                                                                                                                                                                                                                     | RNF Desempenho              |
| `006_add_cafe_meal.sql`               | aceita `meal = 'cafe'` (café da manhã) em `menu_entries` e `reviews`                                                                                                                                                                                                          | RF01–RF08                   |
| `007_create_evaluations.sql`          | perguntas/motivos configuráveis, `evaluations` + respostas + motivos, `app_settings`, RPC `submit_evaluation`, perguntas iniciais                                                                                                                                             | RF05–RF11, RF13, RF14, RF16 |
| `008_drop_reviews.sql`                | remove `reviews` — **só depois do deploy** do código de `evaluations` (aborta se houver dados)                                                                                                                                                                                | RF05–RF16                   |
| `009_add_reports_and_attachments.sql` | `evaluations.comment_kind` (comentário/denúncia), `evaluation_attachments`, bucket privado `evaluation-attachments`, RPC `submit_evaluation_v2` (aditiva)                                                                                                                     | RF05, RF08, RF10, RF16      |
| `010_drop_submit_evaluation_v1.sql`   | remove a RPC `submit_evaluation` antiga — **só depois do deploy** do código da 009                                                                                                                                                                                            | —                           |
| `011_create_notifications.sql`        | `notifications` (avisos enviados pelo admin) e `push_subscriptions` (aparelhos inscritos para push, sem identidade) + RLS — aditiva                                                                                                                                           | RF15, RF14                  |
| `012_create_evaluation_ip_limits.sql` | `evaluation_ip_limits` + função `check_and_increment_ip_limit` (3 avaliações por IP por dia, sem gravar o IP em texto puro) — aditiva                                                                                                                                         | RF14                        |
| `013_release_ip_limit.sql`            | função `release_ip_limit` — devolve a vaga do limite por IP quando a avaliação não foi gravada (409 duplicada, falha de upload/banco) — aditiva                                                                                                                               | RF14                        |
| `014_add_report_treatment.sql`        | `evaluations.treatment_*` (situação, anotação, quem/quando tratou a denúncia) + gatilho "denúncia nasce recebida" — aditiva                                                                                                                                                   | RF08, RF10, RF16            |
| `015_add_menu_components.sql`         | `menu_entries.garnish/salads/item_flags` (guarnição, saladas, lácteos/glúten/origem animal por item) + configurações itens fixos, nutricionista e aviso — aditiva                                                                                                             | RF01–RF03                   |
| `016_add_menu_fixed_items.sql`        | `menu_entries.fixed_items` (itens fixos ajustados só naquela refeição; null = lista padrão de `app_settings`) — aditiva                                                                                                                                                       | RF01–RF03                   |
| `017_daily_limits_per_device.sql`     | renomeia `evaluation_ip_limits` → `evaluation_daily_limits` (chave genérica hasheada) + funções `check_and_increment_daily_limit`/`release_daily_limit`: 3 avaliações por dia por aparelho/conta + teto por IP; as funções antigas viram atalhos — pode rodar antes do deploy | RF14                        |

## Convenção para novas migrations

- Nome: `NNN_verbo_descricao.sql` (ex.: `004_add_index_reviews_date.sql`), com
  `NNN` sequencial e sem reaproveitar números já usados.
- Cada arquivo deve ser idempotente quando possível (`create table if not
exists`, `create index if not exists`) para poder ser reaplicado sem erro.
- RLS fica sempre ligado nas tabelas novas, mesmo que o backend acesse via
  service role (que ignora RLS) — é defesa em profundidade caso a chave
  anônima algum dia leia/escreva direto numa tabela (ver
  `docs/decisoes-tecnicas.md` na raiz do repo).
- Depois de aplicar no Supabase, commitar o arquivo `sql/NNN_*.sql`
  correspondente no mesmo PR da mudança de código que depende dele.
