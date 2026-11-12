import { randomUUID } from 'node:crypto';
import { supabase } from '../lib/supabase';
import {
  AnsweredOption,
  EvaluationFilters,
  EvaluationListItem,
  EvaluationReport,
  EvaluationRow,
  isTreatmentStatus,
  MenuDish,
  Question,
  REPORT_CATEGORY_LABELS,
  REPORT_PRIORITY_LABELS,
  REPORT_TREATMENT_LABELS,
  ReportEvent,
  ReportEventKind,
  ReportFacts,
  MuralItem,
  ReportTreatment,
  ReportUpdate,
  TrackedReport,
} from '../types/evaluation';
import { ParsedAttachment } from '../utils/attachments';
import { MEAL_LABELS } from '../types/menu';
import { buildCsv } from '../utils/csv';
import { addDays, todayInRuTimeZone } from '../utils/dates';
import { dedupeKey, ipHashKey, trackingHash } from '../utils/dedupe';
import { formatTrackingCode, generateTrackingCode, normalizeTrackingCode } from '../utils/tracking';
import { ServiceError } from '../utils/service-error';
import { positiveIntFromEnv } from '../utils/env';
import {
  filterEvaluations,
  finalizeReport,
  REPORT_SLA_DAYS,
  reportQuestions,
  validateSubmission,
} from './evaluation-rules';
import * as questionsService from './questions.service';

// Código do Postgres para violação de unique — aqui, a mesma pessoa
// (aparelho/conta) avaliando de novo a mesma refeição.
const UNIQUE_VIOLATION = '23505';

// Limite de linhas por consulta de relatório/histórico — protege a função
// serverless de carregar a base inteira; o painel filtra por período.
const MAX_ROWS = 5000;
// O PostgREST do Supabase devolve no máximo 1000 linhas por requisição ("Max
// rows" do projeto, padrão 1000), mesmo com .limit() maior: sem paginar, um
// período com mais de 1000 avaliações saía no dashboard, no histórico e no
// CSV calculado só sobre as 1000 mais recentes, sem aviso. As consultas
// abaixo buscam em páginas deste tamanho — se o "Max rows" do projeto for
// reduzido no painel do Supabase, reduzir aqui também.
const PAGE_SIZE = 1000;

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

// Junta as páginas de uma consulta (montada de novo a cada página com o
// intervalo .range(from, to)) até a última ou até MAX_ROWS. Pede uma linha
// a mais que o teto só para saber se sobrou algo: truncated = true quando o
// período tem mais que MAX_ROWS linhas (o painel avisa em vez de mostrar
// uma parte calado). O relatório não passa por aqui: agrega no banco.
async function fetchAllPages(
  page: (from: number, to: number) => PageResult
): Promise<{ data: unknown[]; truncated: boolean; error: { message: string } | null }> {
  const rows: unknown[] = [];
  for (let from = 0; from <= MAX_ROWS; from += PAGE_SIZE) {
    const to = Math.min(from + PAGE_SIZE, MAX_ROWS + 1) - 1;
    const { data, error } = await page(from, to);
    if (error) return { data: rows, truncated: false, error };
    const items = data ?? [];
    rows.push(...items);
    if (items.length < to - from + 1) break;
  }
  const truncated = rows.length > MAX_ROWS;
  return { data: truncated ? rows.slice(0, MAX_ROWS) : rows, truncated, error: null };
}

// Bucket PRIVADO do Supabase Storage (sql/009): imagens só saem por URL
// assinada, gerada aqui para o admin, válida por SIGNED_URL_SECONDS.
const ATTACHMENTS_BUCKET = 'evaluation-attachments';
const SIGNED_URL_SECONDS = 60 * 60;

// RF08/LGPD — prazo de guarda das fotos definido com a CIAE: 90 dias contados
// de quando a avaliação foi respondida (evaluations.created_at), não da data
// da refeição avaliada (a janela retroativa é só de alguns dias, então na
// prática é quase a mesma data, mas created_at é o critério certo).
const ATTACHMENTS_RETENTION_DAYS = 90;
// Um lote por execução do job diário de limpeza — sobra fica pro dia
// seguinte, então não precisa dar conta do acervo inteiro de uma vez.
const CLEANUP_BATCH_SIZE = 500;

// RF14 + LGPD — limites diários de avaliação (decisão do projeto, 10/2026),
// complementares à deduplicação por refeição (dedupe_key):
// - por APARELHO (ou conta, se logado): 3 por dia — é o limite que vale pro
//   uso normal; a chave é o mesmo HMAC do dedupe_key, nada em texto puro;
// - por IP (rede): teto só pra cortar spam saindo de um ponto só. Todo mundo
//   no Wi-Fi do campus divide UM IP público, então esse teto precisa caber o
//   RU inteiro num dia (mais de 1.000 alunos, até 3 refeições): 3.000. O
//   padrão antigo, 30, bloqueava o campus todo a partir da 31ª avaliação do
//   dia (11/2026).
// Os dois ajustáveis por variável de ambiente (ver .env.example e
// decisoes-tecnicas.md); sql/017.
const EVALUATIONS_PER_DEVICE_PER_DAY = positiveIntFromEnv('EVALUATIONS_PER_DEVICE_PER_DAY', 3);
const EVALUATIONS_PER_IP_PER_DAY = positiveIntFromEnv('EVALUATIONS_PER_IP_PER_DAY', 3000);

// Sobe as imagens antes de gravar a avaliação e devolve os caminhos. Se uma
// falhar, apaga as que já subiram — nada de arquivo órfão sem avaliação.
async function uploadAttachments(mealDate: string, attachments: ParsedAttachment[]) {
  const uploaded: { storage_path: string; content_type: string; size_bytes: number }[] = [];

  for (const attachment of attachments) {
    const path = `${mealDate.slice(0, 7)}/${randomUUID()}.${attachment.extension}`;
    const { error } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .upload(path, attachment.buffer, { contentType: attachment.contentType, upsert: false });

    if (error) {
      console.error('Erro ao enviar imagem da avaliação:', error);
      await removeAttachments(uploaded.map((u) => u.storage_path));
      throw new ServiceError(500, 'Não foi possível enviar as imagens. Tente novamente.');
    }

    uploaded.push({
      storage_path: path,
      content_type: attachment.contentType,
      size_bytes: attachment.buffer.length,
    });
  }

  return uploaded;
}

async function removeAttachments(paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove(paths);
  if (error) console.error('Erro ao remover imagens órfãs:', error);
}

/** Formulário público: perguntas ativas + janela retroativa + "hoje" do RU. */
export async function getForm() {
  const [questions, settings] = await Promise.all([
    questionsService.listQuestions(true),
    questionsService.getSettings(),
  ]);

  return { questions, retroDays: settings.retroDays, today: todayInRuTimeZone() };
}

// Identifica o usuário a partir do header Authorization, se presente e
// válido. Login é opcional em POST /evaluations: um token ausente ou
// inválido não derruba a requisição. O id serve só para a chave
// anti-duplicidade — nunca é gravado junto da avaliação.
export async function resolveUserIdFromToken(
  authHeader: string | undefined
): Promise<string | null> {
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();

  try {
    const { data } = await supabase.auth.getUser(token);
    return data?.user?.id ?? null;
  } catch (err) {
    // Auth fora do ar não pode derrubar uma avaliação anônima: segue como
    // aparelho sem login (a chave anti-duplicidade usa o deviceId)
    console.error('Falha ao validar token opcional da avaliação:', err);
    return null;
  }
}

// Incrementa o contador diário da chave (aparelho/conta ou IP) e diz se ainda
// está dentro do limite — na mesma operação, pra duas requisições ao mesmo
// tempo não passarem as duas (sql/017, check_and_increment_daily_limit).
async function consumeDailyLimit(key: string, day: string, limit: number): Promise<boolean> {
  const { data, error } = await supabase.rpc('check_and_increment_daily_limit', {
    p_key: key,
    p_day: day,
    p_limit: limit,
  });

  if (error) {
    console.error('Erro ao checar limite diário de avaliações:', error);
    throw new ServiceError(500, 'Não foi possível registrar a avaliação');
  }

  return data === true;
}

// Devolve as vagas dos limites diários quando a avaliação não foi gravada
// (refeição já avaliada, upload que falhou, erro do banco). Sem isso, duas
// tentativas repetidas da mesma refeição — comum num refresh depois de um
// erro de rede — consumiam a cota do dia e a pessoa não conseguia mais
// avaliar a terceira refeição (sql/017, release_daily_limit).
async function releaseDailyLimits(keys: string[], day: string) {
  await Promise.all(
    keys.map(async (key) => {
      const { error } = await supabase.rpc('release_daily_limit', { p_key: key, p_day: day });
      if (error) console.error('Erro ao devolver a vaga do limite diário:', error);
    })
  );
}

// RF05–RF08, RF14 — valida e grava uma avaliação (anônima por construção).
// ip: usado só pro teto diário por rede (hash, nunca gravado em texto puro) —
// nunca pra identificar quem avaliou.
export async function submitEvaluation(body: unknown, userId: string | null, ip: string) {
  const form = await getForm();
  const result = validateSubmission(body, {
    questions: form.questions,
    today: form.today,
    retroDays: form.retroDays,
  });

  if (!result.ok) {
    throw new ServiceError(400, result.error);
  }

  const { mealDate, meal, comment, commentKind, attachments, deviceId, answers } = result.value;
  // mesma chave da deduplicação por refeição: aparelho, ou conta se logado
  const key = dedupeKey(userId ? { userId } : { deviceId });
  const ipHash = ipHashKey(ip);

  // Limites checados antes de subir qualquer foto, pra não gastar upload numa
  // avaliação que vai ser recusada. Primeiro o do aparelho (o que vale no uso
  // normal), depois o teto da rede.
  if (!(await consumeDailyLimit(key, form.today, EVALUATIONS_PER_DEVICE_PER_DAY))) {
    throw new ServiceError(
      429,
      `Limite de ${EVALUATIONS_PER_DEVICE_PER_DAY} avaliações por dia atingido neste aparelho. Tente novamente amanhã.`
    );
  }

  if (!(await consumeDailyLimit(ipHash, form.today, EVALUATIONS_PER_IP_PER_DAY))) {
    await releaseDailyLimits([key], form.today);
    throw new ServiceError(
      429,
      'Limite de avaliações por dia atingido para esta rede. Tente de novo em outra rede ou amanhã.'
    );
  }

  const limitKeys = [key, ipHash];

  let uploaded: Awaited<ReturnType<typeof uploadAttachments>>;
  try {
    uploaded = await uploadAttachments(mealDate, attachments);
  } catch (err) {
    await releaseDailyLimits(limitKeys, form.today);
    throw err;
  }

  const { data, error } = await supabase.rpc('submit_evaluation_v2', {
    p_meal_date: mealDate,
    p_meal: meal,
    p_comment: comment,
    p_comment_kind: commentKind,
    p_dedupe_key: key,
    p_answers: answers,
    p_attachments: uploaded,
  });

  if (error) {
    await Promise.all([
      removeAttachments(uploaded.map((u) => u.storage_path)),
      releaseDailyLimits(limitKeys, form.today),
    ]);
    if (error.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Você já avaliou esta refeição. Obrigado!');
    }
    console.error('Erro ao registrar avaliação:', error);
    throw new ServiceError(500, 'Não foi possível registrar a avaliação');
  }

  const id = data as string;
  if (commentKind !== 'denuncia') return { id };

  // RF08/RF14 — código para quem denunciou acompanhar (sql/025). Melhor
  // esforço: se não gravar, a denúncia já está registrada e a resposta só
  // sai sem código (a tela explica).
  const code = generateTrackingCode();
  const { error: trackingError } = await supabase
    .from('evaluations')
    .update({ report_tracking_hash: trackingHash(code) })
    .eq('id', id);
  if (trackingError) {
    console.error('Erro ao gravar o código de acompanhamento:', trackingError);
    return { id, trackingCode: null };
  }
  return { id, trackingCode: formatTrackingCode(code) };
}

// Campos do tratamento da denúncia (sql/014 + sql/019). Os nomes de quem
// tratou e do responsável vêm do profiles pelas FKs — são admins, nunca quem
// denunciou (RF14).
const TREATMENT_SELECT =
  'treatment_status, treatment_note, treatment_updated_at, treatment_updated_by:profiles!evaluations_treatment_updated_by_id_fkey(name), report_number, report_priority, report_category, report_assignee_id, report_assignee:profiles!evaluations_report_assignee_id_fkey(name), report_first_action_at, report_resolved_at, report_public_response, report_public_response_at, report_public_summary, report_on_mural';

// embed to-one do profiles: objeto em runtime, lista só nos tipos do cliente
function embeddedName(embed: { name: string } | { name: string }[] | null | undefined) {
  return (Array.isArray(embed) ? embed[0]?.name : embed?.name) ?? null;
}

// Situação efetiva: denúncia sem situação gravada (anterior à migration 014,
// ou gatilho ausente) conta como "recebida"; sem prioridade, "média".
function treatmentOf(row: EvaluationRow): ReportTreatment | null {
  if (row.comment_kind !== 'denuncia') return null;
  const assigneeName = embeddedName(row.report_assignee);
  return {
    status: row.treatment_status ?? 'recebida',
    note: row.treatment_note ?? null,
    updatedAt: row.treatment_updated_at ?? null,
    updatedByName: embeddedName(row.treatment_updated_by),
    number: row.report_number ?? null,
    priority: row.report_priority ?? 'media',
    category: row.report_category ?? null,
    assignee: row.report_assignee_id
      ? { id: row.report_assignee_id, name: assigneeName ?? 'Admin removido' }
      : null,
    firstActionAt: row.report_first_action_at ?? null,
    resolvedAt: row.report_resolved_at ?? null,
    publicResponse: row.report_public_response ?? null,
    publicResponseAt: row.report_public_response_at ?? null,
    publicSummary: row.report_public_summary ?? null,
    onMural: row.report_on_mural === true,
  };
}

// Opção escolhida, embutida pela FK option_id (a que valia quando a pessoa
// respondeu). O cliente sem tipos gerados tipa o embed como lista; em
// runtime é objeto — a lista é só defesa.
type OptionEmbed = Omit<AnsweredOption, 'score'> & { score: number | string };
type RawAnswer = Omit<EvaluationRow['evaluation_answers'][number], 'option'> & {
  answer_options?: OptionEmbed | OptionEmbed[] | null;
};

function toAnsweredOption(embed: RawAnswer['answer_options']): AnsweredOption | null {
  const option = Array.isArray(embed) ? embed[0] : embed;
  return option ? { ...option, score: Number(option.score) } : null;
}

async function fetchEvaluations(
  filters: EvaluationFilters
): Promise<{ rows: EvaluationRow[]; truncated: boolean }> {
  const { data, truncated, error } = await fetchAllPages((from, to) => {
    let query = supabase
      .from('evaluations')
      .select(
        `id, meal_date, meal, comment, comment_kind, created_at, ${TREATMENT_SELECT}, evaluation_attachments(id, storage_path, content_type), evaluation_answers(question_id, option_id, detail, answer_options(id, value, label, score, negative), evaluation_answer_reasons(reason_id))`
      )
      .gte('meal_date', filters.from)
      .lte('meal_date', filters.to);

    if (filters.meal) query = query.eq('meal', filters.meal);
    if (filters.commentKind) query = query.eq('comment_kind', filters.commentKind);
    if (filters.treatmentStatus) {
      query = query.eq('comment_kind', 'denuncia');
      // "recebida" inclui denúncias sem situação gravada (ver treatmentOf)
      query =
        filters.treatmentStatus === 'recebida'
          ? query.or('treatment_status.eq.recebida,treatment_status.is.null')
          : query.eq('treatment_status', filters.treatmentStatus);
    }

    // id desempata a ordem: sem ele, avaliações com o mesmo meal_date e
    // created_at podiam trocar de página entre uma requisição e a outra
    return query
      .order('meal_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
  });

  if (error) {
    console.error('Erro ao consultar avaliações:', error);
    throw new ServiceError(500, 'Não foi possível consultar as avaliações');
  }

  // sem tipos gerados do banco, o cliente tipa o embed de profiles como lista
  const rows = (
    data as (Omit<EvaluationRow, 'evaluation_answers'> & {
      evaluation_answers: RawAnswer[];
    })[]
  ).map((row) => ({
    ...row,
    evaluation_answers: row.evaluation_answers.map(({ answer_options, ...answer }) => ({
      ...answer,
      option: toAnsweredOption(answer_options),
    })),
  }));
  return { rows: filterEvaluations(rows, filters), truncated };
}

// RF10/RF16 — histórico filtrável (período, refeição, pergunta, motivo,
// só denúncias), com as imagens anexadas como URLs assinadas temporárias.
// Cada imagem ganha duas URLs: "url" (exibição inline, pro thumbnail) e
// "downloadUrl" (mesmo arquivo, com Content-Disposition: attachment — a
// CIAE pediu que a foto possa ser baixada, não só vista na tela).
export async function listEvaluations(
  filters: EvaluationFilters
): Promise<{ items: EvaluationListItem[]; truncated: boolean }> {
  const { rows, truncated } = await fetchEvaluations(filters);
  const paths = rows.flatMap((row) =>
    (row.evaluation_attachments ?? []).map((a) => a.storage_path)
  );

  const urls = new Map<string, string>();
  const downloadUrls = new Map<string, string>();

  if (paths.length > 0) {
    const bucket = supabase.storage.from(ATTACHMENTS_BUCKET);
    const [viewResult, downloadResult] = await Promise.all([
      bucket.createSignedUrls(paths, SIGNED_URL_SECONDS),
      bucket.createSignedUrls(paths, SIGNED_URL_SECONDS, { download: true }),
    ]);

    // sem as URLs o histórico ainda é útil; as imagens aparecem como indisponíveis
    if (viewResult.error) console.error('Erro ao gerar links de visualização:', viewResult.error);
    if (downloadResult.error)
      console.error('Erro ao gerar links de download:', downloadResult.error);

    for (const item of viewResult.data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
    for (const item of downloadResult.data ?? []) {
      if (item.path && item.signedUrl) downloadUrls.set(item.path, item.signedUrl);
    }
  }

  const items = rows.map((row) => ({
    id: row.id,
    meal_date: row.meal_date,
    meal: row.meal,
    comment: row.comment,
    comment_kind: row.comment_kind,
    created_at: row.created_at,
    evaluation_answers: row.evaluation_answers,
    treatment: treatmentOf(row),
    attachments: (row.evaluation_attachments ?? []).map((a) => ({
      id: a.id,
      url: urls.get(a.storage_path) ?? null,
      downloadUrl: downloadUrls.get(a.storage_path) ?? null,
    })),
  }));
  return { items, truncated };
}

// Código do Postgres das exceções da RPC update_report (sql/019).
const REPORT_NOT_FOUND = 'P0002';
const INVALID_ASSIGNEE = '22023';
// id que nem é uuid (invalid_text_representation): também "não encontrada"
const INVALID_UUID = '22P02';

// RF08 — gestão da denúncia: situação, prioridade, categoria, responsável e
// anotação. A RPC aplica só o que mudou e grava um evento na linha do tempo
// para cada mudança, na mesma transação; quem fez é o admin logado.
export async function updateTreatment(
  id: string,
  input: ReportUpdate,
  admin: { id: string; name: string }
): Promise<ReportTreatment> {
  const { error } = await supabase.rpc('update_report', {
    p_evaluation_id: id,
    p_actor_id: admin.id,
    p_status: input.status ?? null,
    p_priority: input.priority ?? null,
    p_set_category: input.category !== undefined,
    p_category: input.category ?? null,
    p_set_assignee: input.assigneeId !== undefined,
    p_assignee_id: input.assigneeId ?? null,
    p_note: input.note ?? null,
  });

  if (error) {
    if (error.code === REPORT_NOT_FOUND || error.code === INVALID_UUID) {
      throw new ServiceError(404, 'Denúncia não encontrada');
    }
    if (error.code === INVALID_ASSIGNEE) {
      throw new ServiceError(
        400,
        'O responsável precisa ser um admin ou uma nutricionista com a aba Denúncias'
      );
    }
    console.error('Erro ao registrar tratamento da denúncia:', error);
    throw new ServiceError(500, 'Não foi possível registrar o tratamento da denúncia');
  }

  const { data, error: readError } = await supabase
    .from('evaluations')
    .select(`id, comment_kind, ${TREATMENT_SELECT}`)
    .eq('id', id)
    .maybeSingle();

  if (readError || !data) {
    console.error('Erro ao reler a denúncia tratada:', readError);
    throw new ServiceError(
      500,
      'Tratamento registrado, mas não foi possível recarregar a denúncia'
    );
  }

  return treatmentOf(data as unknown as EvaluationRow) as ReportTreatment;
}

// RF08/RF16 — linha do tempo de uma denúncia, da mais antiga para a mais
// recente. O nome de quem agiu vem do profiles (admin).
export async function listReportEvents(id: string): Promise<ReportEvent[]> {
  const { data, error } = await supabase
    .from('report_events')
    .select(
      'id, kind, from_value, to_value, note, created_at, actor:profiles!report_events_actor_id_fkey(name)'
    )
    .eq('evaluation_id', id)
    .order('created_at', { ascending: true })
    .limit(500);

  if (error) {
    if (error.code === INVALID_UUID) throw new ServiceError(404, 'Denúncia não encontrada');
    console.error('Erro ao consultar a linha do tempo da denúncia:', error);
    throw new ServiceError(500, 'Não foi possível carregar o histórico da denúncia');
  }

  type RawEvent = {
    id: string;
    kind: ReportEventKind;
    from_value: string | null;
    to_value: string | null;
    note: string | null;
    created_at: string;
    actor: { name: string } | { name: string }[] | null;
  };

  return ((data ?? []) as unknown as RawEvent[]).map((e) => ({
    id: e.id,
    kind: e.kind,
    from: e.from_value,
    to: e.to_value,
    note: e.note,
    actorName: embeddedName(e.actor),
    createdAt: e.created_at,
  }));
}

// RF08/LGPD — remove do Storage e do banco as fotos com mais de
// ATTACHMENTS_RETENTION_DAYS (90 dias, decisão da CIAE). Chamado pelo
// workflow diário de limpeza (.github/workflows/cleanup-attachments.yml),
// nunca pelo painel. Não toca no texto do comentário/denúncia nem nas
// respostas — só as imagens têm prazo de guarda.
export async function cleanupOldAttachments(): Promise<{ removed: number }> {
  const cutoff = addDays(todayInRuTimeZone(), -ATTACHMENTS_RETENTION_DAYS);
  const cutoffIso = `${cutoff}T00:00:00-03:00`; // início do dia em America/Sao_Paulo

  const { data, error } = await supabase
    .from('evaluation_attachments')
    .select('id, storage_path, evaluations!inner(created_at)')
    .lt('evaluations.created_at', cutoffIso)
    .limit(CLEANUP_BATCH_SIZE);

  if (error) {
    console.error('Erro ao consultar anexos vencidos:', error);
    throw new ServiceError(500, 'Não foi possível consultar os anexos vencidos');
  }

  const rows = data ?? [];
  if (rows.length === 0) return { removed: 0 };

  const paths = rows.map((r) => r.storage_path as string);
  const ids = rows.map((r) => r.id as string);

  const { error: removeError } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove(paths);
  if (removeError) {
    console.error('Erro ao remover arquivos vencidos do Storage:', removeError);
    throw new ServiceError(500, 'Não foi possível remover os arquivos do Storage');
  }

  const { error: deleteError } = await supabase
    .from('evaluation_attachments')
    .delete()
    .in('id', ids);

  if (deleteError) {
    // os arquivos já saíram do Storage; o registro órfão no banco só deixa
    // de aparecer pro admin (createSignedUrls falha para o path e o
    // frontend já trata isso como "imagem indisponível") — não é perda de
    // dado, mas precisa de limpeza manual depois.
    console.error('Erro ao remover registros de anexos vencidos:', deleteError);
    throw new ServiceError(
      500,
      'Arquivos removidos do Storage, mas os registros no banco não — verifique manualmente'
    );
  }

  return { removed: rows.length };
}

// Pratos do cardápio no período, para o ranking "pratos melhor e pior
// avaliados" (RF09 cruzando RF01/RF03). Se a consulta falhar, o relatório
// sai sem o ranking em vez de derrubar o dashboard inteiro.
async function fetchMenuDishes(filters: EvaluationFilters): Promise<MenuDish[]> {
  // até 366 dias × 3 refeições: passa de uma página do PostgREST
  const { data, error } = await fetchAllPages((from, to) => {
    let query = supabase
      .from('menu_entries')
      .select('date, meal, main_dish')
      .gte('date', filters.from)
      .lte('date', filters.to);
    if (filters.meal) query = query.eq('meal', filters.meal);
    return query.order('date', { ascending: true }).order('meal').range(from, to);
  });
  if (error) {
    console.error('Erro ao consultar o cardápio para o relatório:', error);
    return [];
  }
  return data as MenuDish[];
}

// Somas e contagens do período, agregadas no Postgres (RPC
// evaluation_report_facts, sql/024) — sem baixar as avaliações nem parar
// num teto de linhas.
async function fetchReportFacts(
  filters: EvaluationFilters,
  questions: Question[],
  now: Date
): Promise<ReportFacts> {
  const { focus, overall, dish } = reportQuestions(questions, filters);
  const { data, error } = await supabase.rpc('evaluation_report_facts', {
    p_from: filters.from,
    p_to: filters.to,
    p_meal: filters.meal ?? null,
    p_comment_kind: filters.commentKind ?? null,
    p_treatment_status: filters.treatmentStatus ?? null,
    p_question_id: filters.questionId ?? null,
    p_reason_id: filters.reasonId ?? null,
    p_focus_id: focus?.id ?? null,
    p_dish_question_id: dish?.id ?? null,
    p_overall_id: overall?.id ?? null,
    p_now: now.toISOString(),
    p_sla_days: REPORT_SLA_DAYS,
  });

  if (error || !data) {
    console.error('Erro ao agregar o relatório:', error);
    throw new ServiceError(500, 'Não foi possível montar o relatório');
  }
  return data as ReportFacts;
}

// RF09/RF11 — indicadores, recorrências de motivos, série diária e os
// recortes por refeição, dia da semana e prato do cardápio.
export async function getReport(filters: EvaluationFilters): Promise<EvaluationReport> {
  const now = new Date();
  const [questions, menu, settings] = await Promise.all([
    questionsService.listQuestions(false),
    fetchMenuDishes(filters),
    questionsService.getSettings(),
  ]);
  const facts = await fetchReportFacts(filters, questions, now);

  return finalizeReport(facts, questions, filters, menu, {
    target: settings.satisfactionTarget,
    now,
  });
}

// RF13 — CSV em formato "longo": uma linha por resposta, com os textos já
// legíveis (pergunta, resposta, motivos) e a pontuação da opção escolhida,
// pronto para planilha.
// Protocolo exibido: DEN-0042 (mesmo formato do painel).
function reportProtocol(number: number) {
  return `DEN-${String(number).padStart(4, '0')}`;
}

export async function exportCsv(filters: EvaluationFilters) {
  const [{ rows, truncated }, questions] = await Promise.all([
    fetchEvaluations(filters),
    questionsService.listQuestions(false),
  ]);

  const questionsById = new Map<string, Question>(questions.map((q) => [q.id, q]));
  const reasonLabels = new Map(questions.flatMap((q) => q.reasons.map((r) => [r.id, r.label])));

  const lines = rows.flatMap((row) => {
    const treatment = treatmentOf(row);
    return row.evaluation_answers.map((answer) => {
      const question = questionsById.get(answer.question_id);
      return {
        avaliacao_id: row.id,
        respondida_em: row.created_at,
        data_refeicao: row.meal_date,
        refeicao: MEAL_LABELS[row.meal],
        indicador: question?.dimension ?? answer.question_id,
        pergunta: question?.prompt ?? '',
        resposta: answer.option?.label ?? answer.option_id,
        pontuacao: answer.option?.score ?? '',
        negativa: answer.option?.negative ? 'sim' : 'não',
        motivos: answer.evaluation_answer_reasons
          .map((r) => reasonLabels.get(r.reason_id) ?? r.reason_id)
          .join('; '),
        detalhe: answer.detail,
        tipo_texto: row.comment_kind === 'denuncia' ? 'denúncia' : row.comment ? 'comentário' : '',
        comentario_geral: row.comment,
        imagens_anexadas: row.evaluation_attachments?.length ?? 0,
        protocolo_denuncia: treatment?.number ? reportProtocol(treatment.number) : '',
        situacao_denuncia: treatment ? REPORT_TREATMENT_LABELS[treatment.status] : '',
        prioridade_denuncia: treatment ? REPORT_PRIORITY_LABELS[treatment.priority] : '',
        categoria_denuncia: treatment?.category ? REPORT_CATEGORY_LABELS[treatment.category] : '',
        responsavel_denuncia: treatment?.assignee?.name ?? '',
        tratamento_denuncia: treatment?.note ?? '',
        tratada_por: treatment?.updatedByName ?? '',
        tratada_em: treatment?.updatedAt ?? '',
        resolvida_em: treatment?.resolvedAt ?? '',
      };
    });
  });

  const columns = [
    'avaliacao_id',
    'respondida_em',
    'data_refeicao',
    'refeicao',
    'indicador',
    'pergunta',
    'resposta',
    'pontuacao',
    'negativa',
    'motivos',
    'detalhe',
    'tipo_texto',
    'comentario_geral',
    'imagens_anexadas',
    'protocolo_denuncia',
    'situacao_denuncia',
    'prioridade_denuncia',
    'categoria_denuncia',
    'responsavel_denuncia',
    'tratamento_denuncia',
    'tratada_por',
    'tratada_em',
    'resolvida_em',
  ];

  return {
    csv: buildCsv(columns, lines),
    filename: `avaliacoes-${filters.from}-a-${filters.to}.csv`,
    // mais avaliações no período do que o teto: o painel avisa (X-Truncated)
    truncated,
  };
}

// Data de um instante no calendário do RU (o acompanhamento mostra dias,
// não horas).
function ruDay(iso: string | null | undefined): string | null {
  return iso ? todayInRuTimeZone(new Date(iso)) : null;
}

const NOT_FOUND_TRACKING = 'Código não encontrado. Confira se digitou igual ao que recebeu.';

// RF08/RF14 — quem denunciou acompanha pelo código. Só a situação, as datas
// das mudanças e a resposta pública: nada interno (anotação, responsável,
// prioridade). Código mal formado responde igual a código inexistente (404),
// sem dar pista de qual é o caso.
export async function trackReport(rawCode: unknown): Promise<TrackedReport> {
  const code = normalizeTrackingCode(rawCode);
  if (!code) throw new ServiceError(404, NOT_FOUND_TRACKING);

  const { data: row, error } = await supabase
    .from('evaluations')
    .select(
      'id, created_at, treatment_status, report_number, report_category, report_resolved_at, report_public_response, report_public_response_at'
    )
    .eq('report_tracking_hash', trackingHash(code))
    .eq('comment_kind', 'denuncia')
    .maybeSingle();

  if (error) {
    console.error('Erro ao consultar denúncia pelo código:', error);
    throw new ServiceError(500, 'Não foi possível consultar a denúncia');
  }
  if (!row) throw new ServiceError(404, NOT_FOUND_TRACKING);

  const { data: events, error: eventsError } = await supabase
    .from('report_events')
    .select('to_value, created_at')
    .eq('evaluation_id', row.id)
    .eq('kind', 'situacao')
    .order('created_at', { ascending: true })
    .limit(50);

  if (eventsError) {
    console.error('Erro ao consultar as mudanças da denúncia:', eventsError);
    throw new ServiceError(500, 'Não foi possível consultar a denúncia');
  }

  const category = row.report_category as keyof typeof REPORT_CATEGORY_LABELS | null;
  return {
    protocol: row.report_number ? reportProtocol(row.report_number) : null,
    status: row.treatment_status ?? 'recebida',
    category: category ? REPORT_CATEGORY_LABELS[category] : null,
    receivedOn: ruDay(row.created_at) as string,
    resolvedOn: row.treatment_status === 'resolvida' ? ruDay(row.report_resolved_at) : null,
    response: row.report_public_response
      ? { text: row.report_public_response, on: ruDay(row.report_public_response_at) }
      : null,
    updates: (events ?? [])
      .filter((e) => isTreatmentStatus(e.to_value))
      .map((e) => ({ status: e.to_value, on: ruDay(e.created_at) as string })),
  };
}

const MURAL_LIMIT = 20;

// RF08/RF16 — mural "você falou, nós fizemos": denúncias resolvidas cuja
// resposta pública o painel publicou. Sai a categoria, o resumo público do
// que foi relatado (escrito pelo painel, sql/033) e a resposta — nunca o
// texto original da denúncia.
export async function listImprovements(): Promise<MuralItem[]> {
  const { data, error } = await supabase
    .from('evaluations')
    .select('report_category, report_public_summary, report_public_response, report_resolved_at')
    .eq('report_on_mural', true)
    .eq('treatment_status', 'resolvida')
    .order('report_resolved_at', { ascending: false })
    .limit(MURAL_LIMIT);

  if (error) {
    console.error('Erro ao consultar o mural de melhorias:', error);
    throw new ServiceError(500, 'Não foi possível carregar o mural');
  }

  return (data ?? []).map((row) => {
    const category = row.report_category as keyof typeof REPORT_CATEGORY_LABELS | null;
    return {
      category: category ? REPORT_CATEGORY_LABELS[category] : null,
      summary: (row.report_public_summary as string | null) ?? null,
      response: row.report_public_response as string,
      resolvedOn: ruDay(row.report_resolved_at),
    };
  });
}

export interface PublicResponseInput {
  // null = apagar a resposta (e tirar do mural)
  response: string | null;
  // resumo público do que foi relatado; null = apagar, undefined = manter o
  // que está salvo. Obrigatório para ir ao mural.
  summary?: string | null;
  mural: boolean;
}

type PublicResponseFields = Pick<
  ReportTreatment,
  'publicResponse' | 'publicResponseAt' | 'publicSummary' | 'onMural'
>;

// RF08 — resposta para quem denunciou, escrita pelo painel. O mural só
// aceita denúncia resolvida com resposta (o banco também confere a resposta,
// sql/025); se ela voltar a ficar em aberto, sai do mural sozinha (a consulta
// do mural filtra por resolvida).
export async function updatePublicResponse(
  id: string,
  input: PublicResponseInput
): Promise<PublicResponseFields> {
  const { data: current, error: currentError } = await supabase
    .from('evaluations')
    .select(
      'comment_kind, treatment_status, report_public_response, report_public_response_at, report_public_summary'
    )
    .eq('id', id)
    .maybeSingle();

  if (currentError) {
    if (currentError.code === INVALID_UUID) throw new ServiceError(404, 'Denúncia não encontrada');
    console.error('Erro ao consultar a denúncia:', currentError);
    throw new ServiceError(500, 'Não foi possível salvar a resposta');
  }
  if (!current || current.comment_kind !== 'denuncia') {
    throw new ServiceError(404, 'Denúncia não encontrada');
  }
  if (input.mural && (current.treatment_status ?? 'recebida') !== 'resolvida') {
    throw new ServiceError(409, 'Só denúncia resolvida vai para o mural de melhorias.');
  }
  const summary: string | null =
    input.summary === undefined ? (current.report_public_summary ?? null) : input.summary;
  if (input.mural && !summary) {
    throw new ServiceError(400, 'Escreva o que foi relatado antes de publicar no mural.');
  }

  const changed = input.response !== current.report_public_response;
  const update = {
    report_public_response: input.response,
    report_public_response_at: changed
      ? input.response === null
        ? null
        : new Date().toISOString()
      : current.report_public_response_at,
    report_public_summary: summary,
    report_on_mural: input.mural && input.response !== null,
  };

  const { error } = await supabase.from('evaluations').update(update).eq('id', id);
  if (error) {
    console.error('Erro ao salvar a resposta pública:', error);
    throw new ServiceError(500, 'Não foi possível salvar a resposta');
  }

  return {
    publicResponse: update.report_public_response,
    publicResponseAt: update.report_public_response_at ?? null,
    publicSummary: update.report_public_summary,
    onMural: update.report_on_mural,
  };
}
