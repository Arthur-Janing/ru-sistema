import { ANSWER_TONE_BADGE, answerTone, scaleOf } from '../../lib/evaluation';
import type { CommentKind, EvaluationRow, Question } from '../../types';

// Respostas de uma avaliação numa grade compacta (RF10/RF16): uma célula
// por indicador, com a resposta, os motivos e o detalhe. A negativa ganha
// fundo vermelho para o olho achar o problema sem ler linha por linha.
// Usado no Histórico e em Denúncias.
export function EvaluationAnswers({
  answers,
  questionsById,
  reasonLabels,
}: {
  answers: EvaluationRow['evaluation_answers'];
  questionsById: Map<string, Question>;
  reasonLabels: Map<string, string>;
}) {
  if (answers.length === 0) return null;
  return (
    <dl className="evaluation-item__answers">
      {answers.map((answer) => {
        const question = questionsById.get(answer.question_id);
        // a opção embutida é a que valia quando a pessoa respondeu; a faixa
        // vem do tipo atual da pergunta (para o "neutro" do meio da escala)
        const tone = answer.option
          ? answerTone(answer.option, question && scaleOf(question.answer_type.options))
          : null;
        const reasons = answer.evaluation_answer_reasons.map(
          (r) => reasonLabels.get(r.reason_id) ?? '?'
        );
        return (
          <div
            key={answer.question_id}
            className={`evaluation-answer${tone ? ` evaluation-answer--${tone}` : ''}`}
          >
            <dt>{question?.dimension ?? 'Pergunta removida'}</dt>
            <dd>
              <span className={`badge${tone ? ` ${ANSWER_TONE_BADGE[tone]}` : ''}`}>
                {answer.option?.label ?? 'Opção removida'}
              </span>
              {reasons.length > 0 && (
                <span className="evaluation-answer__reasons">{reasons.join(' · ')}</span>
              )}
              {answer.detail && <em className="evaluation-answer__detail">“{answer.detail}”</em>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

// Texto livre do fim da avaliação, rotulado como comentário ou denúncia —
// no Histórico os dois aparecem misturados.
export function EvaluationComment({
  comment,
  kind,
}: {
  comment: string;
  kind: CommentKind | null;
}) {
  const report = kind === 'denuncia';
  return (
    <figure
      className={`evaluation-item__comment${report ? ' evaluation-item__comment--report' : ''}`}
    >
      <figcaption>{report ? 'Denúncia' : 'Comentário'}</figcaption>
      <blockquote>“{comment}”</blockquote>
    </figure>
  );
}
