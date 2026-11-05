import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CircleCheckBig,
  ClipboardPen,
  Copy,
  Megaphone,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import {
  getDeviceId,
  isNegativeAnswer,
  mealFromLink,
  type MealLink,
  type MealOption,
} from '../../lib/evaluation';
import type { PreparedImage } from '../../lib/images';
import { saveCode } from '../../lib/trackingCodes';
import type { CommentKind, EvaluationCreated, EvaluationForm, Question } from '../../types';
import { FinalNote } from './FinalNote';
import { ImprovementsWall } from './ImprovementsWall';
import { MealPicker } from './MealPicker';
import { emptyAnswer, REPORT_MIN, type AnswerDraft } from './draft';
import { QuestionField } from './QuestionField';
import { ReportTracker } from './ReportTracker';

type Errors = {
  meal?: string;
  note?: string;
  questions: Record<string, { value?: string; reasons?: string }>;
};

interface Note {
  kind: CommentKind;
  text: string;
  images: PreparedImage[];
}

const emptyNote: Note = { kind: 'comentario', text: '', images: [] };

// Mesmas regras de backend/src/services/evaluation-rules.ts (validateSubmission),
// para avisar antes de enviar — o backend continua validando de novo.
function validate(
  questions: Question[],
  meal: MealOption | null,
  answers: Record<string, AnswerDraft>,
  note: Note
): Errors | null {
  const errors: Errors = { questions: {} };
  if (!meal) errors.meal = 'Escolha a refeição que você quer avaliar.';
  if (note.kind === 'denuncia' && note.text.trim().length < REPORT_MIN) {
    errors.note = `Descreva a denúncia com pelo menos ${REPORT_MIN} caracteres.`;
  }

  let answered = 0;
  for (const question of questions) {
    const answer = answers[question.id] ?? emptyAnswer;
    if (!answer.optionId) {
      if (question.required) errors.questions[question.id] = { value: 'Responda esta pergunta.' };
      continue;
    }
    answered += 1;
    if (
      isNegativeAnswer(question, answer.optionId) &&
      question.reasons.length > 0 &&
      answer.reasonIds.length === 0
    ) {
      errors.questions[question.id] = { reasons: 'Marque pelo menos uma opção.' };
    }
  }

  if (answered === 0 && !errors.meal && Object.keys(errors.questions).length === 0) {
    errors.meal = 'Responda pelo menos uma pergunta.';
  }

  return errors.meal || errors.note || Object.keys(errors.questions).length > 0 ? errors : null;
}

// Cabeçalho numerado de cada passo do formulário.
function StepHead({
  number,
  title,
  titleId,
  description,
}: {
  number: number;
  title: string;
  titleId?: string;
  description?: string;
}) {
  return (
    <div className="step__head">
      <span className="step__num" aria-hidden="true">
        {number}
      </span>
      <div className="step__text">
        <h2 id={titleId}>{title}</h2>
        {description && <p className="muted">{description}</p>}
      </div>
    </div>
  );
}

// RF05 Pesquisa de Satisfação / RF06–RF07 Avaliação do café, almoço e jantar /
// RF08 Comentários / RF14 Pesquisa Anônima — avaliação por dimensões em
// poucos toques, pensada para abrir pelo QR Code no RU. Três passos
// numerados: refeição, perguntas (com progresso) e comentário/denúncia.
// initialMeal: refeição do link do cartaz (?refeicao=agora|cafe|almoco|jantar)
// — já vem marcada no passo 1, e a pessoa pode trocar.
export function AvaliarPage({ initialMeal }: { initialMeal?: MealLink | null } = {}) {
  const [form, setForm] = useState<EvaluationForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [meal, setMeal] = useState<MealOption | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerDraft>>({});
  const [note, setNote] = useState<Note>(emptyNote);
  const [sentReport, setSentReport] = useState(false);
  // código para acompanhar a denúncia (undefined = não é denúncia; null =
  // a denúncia foi registrada, mas o código não pôde ser gravado)
  const [trackingCode, setTrackingCode] = useState<string | null | undefined>();
  const [copied, setCopied] = useState(false);
  const [errors, setErrors] = useState<Errors | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [attempt, setAttempt] = useState(0); // remonta o formulário ao avaliar outra refeição
  const [tab, setTab] = useState<'avaliar' | 'respostas'>('avaliar');
  const summaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<EvaluationForm>('/evaluations/form', { auth: false })
      .then((data) => {
        if (cancelled) return;
        setForm(data);
        if (initialMeal) {
          setMeal(mealFromLink(initialMeal, data.today, new Date().getHours(), data.retroDays));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof ApiError ? err.message : 'Não foi possível carregar a avaliação.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialMeal]);

  function updateAnswer(questionId: string, answer: AnswerDraft) {
    setAnswers((current) => ({ ...current, [questionId]: answer }));
    // depois da primeira tentativa, revalida enquanto a pessoa corrige
    if (errors && form)
      setErrors(validate(form.questions, meal, { ...answers, [questionId]: answer }, note));
  }

  function updateNote(next: Note) {
    setNote(next);
    if (errors && form) setErrors(validate(form.questions, meal, answers, next));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSubmitError(null);

    const found = validate(form.questions, meal, answers, note);
    setErrors(found);
    if (found || !meal) {
      // leva o foco para o resumo de erros (leitor de tela anuncia)
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.post<EvaluationCreated>('/evaluations', {
        mealDate: meal.date,
        meal: meal.meal,
        deviceId: getDeviceId(),
        comment: note.text.trim() || undefined,
        commentKind: note.text.trim() || note.images.length > 0 ? note.kind : undefined,
        attachments: note.images.map((image) => ({ data: image.dataUrl })),
        answers: form.questions
          .filter((q) => answers[q.id]?.optionId)
          .map((q) => {
            const answer = answers[q.id];
            const negative = isNegativeAnswer(q, answer.optionId);
            return {
              questionId: q.id,
              optionId: answer.optionId,
              reasonIds: negative ? answer.reasonIds : [],
              detail: negative ? answer.detail.trim() || undefined : undefined,
            };
          }),
      });
      setSentReport(note.kind === 'denuncia');
      setTrackingCode(created?.trackingCode);
      if (created?.trackingCode) saveCode(created.trackingCode);
      setDone(true);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? err.message : 'Não foi possível enviar sua avaliação.'
      );
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setMeal(null);
    setAnswers({});
    setNote(emptyNote);
    setErrors(null);
    setSubmitError(null);
    setDone(false);
    setTrackingCode(undefined);
    setCopied(false);
    setAttempt((n) => n + 1);
  }

  if (loadError) {
    return (
      <div className="page">
        <p className="notice notice--error">
          <TriangleAlert size={18} />
          {loadError}
        </p>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="page" aria-busy="true">
        <div className="skeleton" style={{ height: 180 }} />
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (done) {
    return (
      <div className="page">
        <div className="panel panel--accent" role="status">
          <div className="done-hero">
            <span className="done-hero__icon" aria-hidden="true">
              <CircleCheckBig size={36} />
            </span>
            <h2>{sentReport ? 'Avaliação e denúncia enviadas' : 'Avaliação enviada'}</h2>
            <p>
              {sentReport
                ? 'A equipe que acompanha o RU vai analisar — obrigado por avisar!'
                : 'Obrigado por ajudar a melhorar o RU!'}
            </p>
            {trackingCode && (
              <div className="tracking-code">
                <span className="muted small">Código para acompanhar a denúncia</span>
                <strong className="tracking-code__value">{trackingCode}</strong>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() =>
                    navigator.clipboard
                      ?.writeText(trackingCode)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false))
                  }
                >
                  <Copy size={16} /> {copied ? 'Copiado' : 'Copiar código'}
                </button>
                <span className="muted small">
                  Guardamos neste aparelho. Anote se for consultar de outro: não há como recuperar o
                  código, porque não sabemos quem denunciou.
                </span>
              </div>
            )}
            {trackingCode === null && (
              <p className="muted small">
                A denúncia foi registrada, mas não conseguimos gerar o código de acompanhamento
                agora.
              </p>
            )}
            <button type="button" className="btn btn-secondary" onClick={reset}>
              Avaliar outra refeição
            </button>
          </div>
        </div>
        {trackingCode && <ReportTracker key={trackingCode} initialCode={trackingCode} />}
      </div>
    );
  }

  const errorCount =
    (errors?.meal ? 1 : 0) +
    (errors?.note ? 1 : 0) +
    Object.values(errors?.questions ?? {}).filter((e) => e.value || e.reasons).length;

  const answeredCount = form.questions.filter((q) => answers[q.id]?.optionId).length;
  const totalQuestions = form.questions.length;
  const progressPercent = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;

  return (
    <div className="page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow eyebrow--blue">Pesquisa de satisfação · anônima</span>
          <h1>Avaliar ou denunciar</h1>
          <p className="lead">
            Avalie a refeição em menos de um minuto e, se precisar, registre uma denúncia com fotos
            no final. Não guardamos quem respondeu.
          </p>
        </div>
      </header>

      <div className="segmented" role="group" aria-label="Seções da página">
        <button type="button" aria-pressed={tab === 'avaliar'} onClick={() => setTab('avaliar')}>
          <ClipboardPen size={15} aria-hidden="true" /> Avaliar
        </button>
        <button
          type="button"
          aria-pressed={tab === 'respostas'}
          onClick={() => setTab('respostas')}
        >
          <Megaphone size={15} aria-hidden="true" /> Respostas públicas
        </button>
      </div>

      {/* RF08 — o que já mudou por causa das denúncias, e o acompanhamento.
          As duas abas ficam montadas: trocar de aba não perde o que já foi
          marcado no formulário. */}
      <div className="stack" hidden={tab !== 'respostas'}>
        <ImprovementsWall showEmpty />
        <ReportTracker />
      </div>

      <form
        key={attempt}
        onSubmit={handleSubmit}
        className="stack"
        noValidate
        hidden={tab !== 'avaliar'}
      >
        <section className="panel step" aria-labelledby="passo-refeicao">
          <StepHead
            number={1}
            title="Qual refeição você quer avaliar?"
            titleId="passo-refeicao"
            description="Sugerimos as mais recentes; dá para escolher outra dentro do prazo."
          />
          <MealPicker
            today={form.today}
            retroDays={form.retroDays}
            value={meal}
            onChange={(next) => {
              setMeal(next);
              if (errors) setErrors(validate(form.questions, next, answers, note));
            }}
            error={errors?.meal}
          />
        </section>

        <section className="panel step" aria-labelledby="perguntas-titulo">
          <StepHead
            number={2}
            title="Como foi?"
            titleId="perguntas-titulo"
            description="Responda o que quiser — só as marcadas com * são obrigatórias."
          />
          {totalQuestions > 0 && (
            <div className="progress" aria-live="polite">
              <span>
                {answeredCount} de {totalQuestions} respondidas
              </span>
              <span className="progress__bar" aria-hidden="true">
                <span style={{ width: `${progressPercent}%` }} />
              </span>
            </div>
          )}
          {form.questions.map((question) => (
            <QuestionField
              key={question.id}
              question={question}
              answer={answers[question.id] ?? emptyAnswer}
              onChange={(answer) => updateAnswer(question.id, answer)}
              errors={errors?.questions[question.id] ?? {}}
            />
          ))}
        </section>

        <FinalNote
          kind={note.kind}
          text={note.text}
          images={note.images}
          error={errors?.note}
          onKindChange={(kind) => updateNote({ ...note, kind })}
          onTextChange={(text) => updateNote({ ...note, text })}
          onImagesChange={(images) => setNote((current) => ({ ...current, images }))}
        />

        <div ref={summaryRef} tabIndex={-1} className="stack--tight" aria-live="assertive">
          {errorCount > 0 && (
            <p className="notice notice--error">
              <TriangleAlert size={18} />
              {errorCount === 1
                ? 'Falta 1 item para enviar — veja a indicação acima.'
                : `Faltam ${errorCount} itens para enviar — veja as indicações acima.`}
            </p>
          )}
          {submitError && (
            <p className="notice notice--error">
              <TriangleAlert size={18} />
              {submitError}
            </p>
          )}
        </div>

        <div className="submit-bar">
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
            {submitting
              ? 'Enviando…'
              : note.kind === 'denuncia'
                ? 'Enviar avaliação e denúncia'
                : 'Enviar avaliação'}
          </button>
          <p className="submit-bar__note">
            <ShieldCheck size={16} aria-hidden="true" />
            Resposta anônima: não pedimos nome, matrícula nem e-mail.
          </p>
        </div>
      </form>
    </div>
  );
}
