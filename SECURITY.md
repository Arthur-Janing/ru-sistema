# Política de segurança

O RU Sistema guarda avaliações anônimas de alunos do RU da UFSC Araranguá,
fotos de denúncias e as contas do painel administrativo. Levamos a sério
qualquer falha que exponha esses dados ou permita agir no painel sem
permissão.

## Como reportar

**Não abra issue pública.** Mande um e-mail para
**ru.sistema.ararangua@gmail.com** com o assunto `[segurança]`, contando:

- o que encontrou e onde (tela, rota da API, arquivo);
- como reproduzir;
- o impacto que você vê (o que alguém conseguiria ler, alterar ou apagar).

Respondemos em até 5 dias úteis. Enquanto a correção não estiver no ar,
pedimos que não divulgue a falha nem acesse dados de outras pessoas além do
necessário para demonstrá-la.

## O que está no escopo

- O frontend publicado (`ru-sistema-frontend.vercel.app`) e a API
  (`ru-sistema-backend.vercel.app`).
- Este repositório: código, migrations e workflows.

Fora do escopo: ataques de negação de serviço, engenharia social contra a
equipe do RU ou da CIAE, e falhas da Vercel, do Supabase ou do GitHub (reporte
direto a eles).

## Versões

Só a versão em produção (a `main`) recebe correções.

## Como o projeto se protege

Resumo do que já existe — detalhes em
[docs/decisoes-tecnicas.md](docs/decisoes-tecnicas.md), seção "Segurança em
camadas":

- o frontend nunca fala direto com o banco; a chave `service_role` só existe
  no backend, e `anon`/`authenticated` não têm privilégio em nenhuma tabela;
- toda rota administrativa exige token válido e papel conferidos no backend;
- contas do painel só por convite, sessões que expiram, cabeçalhos de
  segurança e CSP;
- avaliações sem identidade (HMAC, sem IP nem aparelho em texto puro), fotos
  em bucket privado apagadas em 90 dias;
- CI com auditoria das dependências de produção e varredura de segredos
  (gitleaks); Dependabot com alertas e PRs de correção.
