import { randomUUID } from 'node:crypto';
import { supabase } from '../lib/supabase';
import {
  EvaluationFilters,
  EvaluationListItem,
  EvaluationReport,
  EvaluationRow,
  Question,
} from '../types/evaluation';
import { ParsedAttachment } from '../utils/attachments';
import { MEAL_LABELS } from '../types/menu';
import { buildCsv } from '../utils/csv';
import { todayInRuTimeZone } from '../utils/dates';
import { dedupeKey } from '../utils/dedupe';
import { ServiceError } from '../utils/service-error';
import {
  buildReport,
  filterEvaluations,
  isNegativeAnswer,
  validateSubmission,
} from './evaluation-rules';
import * as questionsService from './questions.service';

// Código do Postgres para violação de unique — aqui, a mesma pessoa
// (aparelho/conta) avaliando de novo a mesma refeição.
const UNIQUE_VIOLATION = '23505';

// Limite de linhas por consulta de relatório/histórico — protege a função
// serverless de carregar a base inteira; o painel filtra por período.
const MAX_ROWS = 5000;

// Bucket PRIVADO do Supabase Storage (sql/009): imagens só saem por URL
// assinada, gerada aqui para o admin, válida por SIGNED_URL_SECONDS.
const ATTACHMENTS_BUCKET = 'evaluation-attachments';
const SIGNED_URL_SECONDS = 60 * 60;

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
  const { data } = await supabase.auth.getUser(token);

  return data?.user?.id ?? null;
}

// RF05–RF08, RF14 — valida e grava uma avaliação (anônima por construção).
export async function submitEvaluation(body: unknown, userId: string | null) {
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
  const key = dedupeKey(userId ? { userId } : { deviceId });
  const uploaded = await uploadAttachments(mealDate, attachments);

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
    await removeAttachments(uploaded.map((u) => u.storage_path));
    if (error.code === UNIQUE_VIOLATION) {
      throw new ServiceError(409, 'Você já avaliou esta refeição. Obrigado!');
    }
    console.error('Erro ao registrar avaliação:', error);
    throw new ServiceError(500, 'Não foi possível registrar a avaliação');
  }

  return { id: data as string };
}

async function fetchEvaluations(filters: EvaluationFilters): Promise<EvaluationRow[]> {
  let query = supabase
    .from('evaluations')
    .select(
      'id, meal_date, meal, comment, comment_kind, created_at, evaluation_attachments(id, storage_path, content_type), evaluation_answers(question_id, value, detail, evaluation_answer_reasons(reason_id))'
    )
    .gte('meal_date', filters.from)
    .lte('meal_date', filters.to);

  if (filters.meal) query = query.eq('meal', filters.meal);
  if (filters.commentKind) query = query.eq('comment_kind', filters.commentKind);

  const { data, error } = await query
    .order('meal_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(MAX_ROWS);

  if (error) {
    console.error('Erro ao consultar avaliações:', error);
    throw new ServiceError(500, 'Não foi possível consultar as avaliações');
  }

  return filterEvaluations((data ?? []) as EvaluationRow[], filters);
}

// RF10/RF16 — histórico filtrável (período, refeição, pergunta, motivo,
// só denúncias), com as imagens anexadas como URLs assinadas temporárias.
export async function listEvaluations(filters: EvaluationFilters): Promise<EvaluationListItem[]> {
  const rows = await fetchEvaluations(filters);
  const paths = rows.flatMap((row) =>
    (row.evaluation_attachments ?? []).map((a) => a.storage_path)
  );

  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data, error } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_SECONDS);

    if (error) {
      // sem as URLs o histórico ainda é útil; as imagens aparecem como indisponíveis
      console.error('Erro ao gerar links das imagens:', error);
    }
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  }

  return rows.map(({ evaluation_attachments, ...row }) => ({
    ...row,
    attachments: (evaluation_attachments ?? []).map((a) => ({
      id: a.id,
      url: urls.get(a.storage_path) ?? null,
    })),
  }));
}

// RF09/RF11 — indicadores, recorrências de motivos e série diária.
export async function getReport(filters: EvaluationFilters): Promise<EvaluationReport> {
  const [rows, questions] = await Promise.all([
    fetchEvaluations(filters),
    questionsService.listQuestions(false),
  ]);

  return buildReport(rows, questions, filters);
}

const VALUE_LABELS: Record<string, string> = {
  otimo: 'Ótimo',
  bom: 'Bom',
  regular: 'Regular',
  ruim: 'Ruim',
  pessimo: 'Péssimo',
  sim: 'Sim',
  nao: 'Não',
};

// RF13 — CSV em formato "longo": uma linha por resposta, com os textos já
// legíveis (pergunta, resposta, motivos), pronto para planilha.
export async function exportCsv(filters: EvaluationFilters) {
  const [rows, questions] = await Promise.all([
    fetchEvaluations(filters),
    questionsService.listQuestions(false),
  ]);

  const questionsById = new Map<string, Question>(questions.map((q) => [q.id, q]));
  const reasonLabels = new Map(questions.flatMap((q) => q.reasons.map((r) => [r.id, r.label])));

  const lines = rows.flatMap((row) =>
    row.evaluation_answers.map((answer) => {
      const question = questionsById.get(answer.question_id);
      return {
        avaliacao_id: row.id,
        respondida_em: row.created_at,
        data_refeicao: row.meal_date,
        refeicao: MEAL_LABELS[row.meal],
        indicador: question?.dimension ?? answer.question_id,
        pergunta: question?.prompt ?? '',
        resposta: VALUE_LABELS[answer.value] ?? answer.value,
        negativa: question && isNegativeAnswer(question, answer.value) ? 'sim' : 'não',
        motivos: answer.evaluation_answer_reasons
          .map((r) => reasonLabels.get(r.reason_id) ?? r.reason_id)
          .join('; '),
        detalhe: answer.detail,
        tipo_texto: row.comment_kind === 'denuncia' ? 'denúncia' : row.comment ? 'comentário' : '',
        comentario_geral: row.comment,
        imagens_anexadas: row.evaluation_attachments?.length ?? 0,
      };
    })
  );

  const columns = [
    'avaliacao_id',
    'respondida_em',
    'data_refeicao',
    'refeicao',
    'indicador',
    'pergunta',
    'resposta',
    'negativa',
    'motivos',
    'detalhe',
    'tipo_texto',
    'comentario_geral',
    'imagens_anexadas',
  ];

  return {
    csv: buildCsv(columns, lines),
    filename: `avaliacoes-${filters.from}-a-${filters.to}.csv`,
  };
}
