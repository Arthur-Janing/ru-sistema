import { ChoiceGroup } from '../../components/ChoiceGroup';
import { isNegativeAnswer } from '../../lib/evaluation';
import type { Question } from '../../types';
import type { AnswerDraft } from './draft';

const DETAIL_MAX = 500;

interface QuestionFieldProps {
  question: Question;
  answer: AnswerDraft;
  onChange: (answer: AnswerDraft) => void;
  errors: { value?: string; reasons?: string };
}

// Uma pergunta da avaliação. As opções vêm do tipo de resposta da pergunta
// (Ótimo…Péssimo, Sim/Não, o que o admin cadastrar). Opção que "indica
// problema" abre na hora "O que aconteceu?" — motivos obrigatórios, vários
// permitidos — e um campo opcional para contar mais.
export function QuestionField({ question, answer, onChange, errors }: QuestionFieldProps) {
  const negative = isNegativeAnswer(question, answer.optionId);
  const options = question.answer_type.options.map((o) => ({ value: o.id, label: o.label }));
  const hasReasons = question.reasons.length > 0;
  const name = `pergunta-${question.id}`;

  function toggleReason(reasonId: string, checked: boolean) {
    onChange({
      ...answer,
      reasonIds: checked
        ? [...answer.reasonIds, reasonId]
        : answer.reasonIds.filter((id) => id !== reasonId),
    });
  }

  return (
    <div className={`question-block${negative ? ' question-block--negative' : ''}`}>
      <ChoiceGroup<string>
        name={name}
        legend={
          <>
            <span className="question-block__dimension">{question.dimension}</span>
            {question.prompt}
          </>
        }
        options={options}
        value={answer.optionId}
        required={question.required}
        error={errors.value}
        onChange={(optionId) =>
          // trocar para uma resposta positiva limpa os motivos já marcados
          onChange(
            isNegativeAnswer(question, optionId)
              ? { ...answer, optionId }
              : { optionId, reasonIds: [], detail: '' }
          )
        }
      />

      {negative && (
        <div className="question-block__followup">
          {hasReasons && (
            <fieldset
              className="reasons"
              aria-describedby={errors.reasons ? `${name}-motivos-erro` : undefined}
              aria-invalid={errors.reasons ? true : undefined}
            >
              <legend>
                O que aconteceu?
                <span className="required-mark" aria-hidden="true">
                  {' '}
                  *
                </span>
                <span className="visually-hidden"> (obrigatório, marque um ou mais)</span>
              </legend>
              {question.reasons.map((reason) => (
                <label key={reason.id} className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={answer.reasonIds.includes(reason.id)}
                    onChange={(e) => toggleReason(reason.id, e.target.checked)}
                  />
                  {reason.label}
                </label>
              ))}
              {errors.reasons && (
                <p id={`${name}-motivos-erro`} className="error-text">
                  {errors.reasons}
                </p>
              )}
            </fieldset>
          )}

          <div className="field">
            <label htmlFor={`${name}-detalhe`}>Quer contar um pouco mais? (opcional)</label>
            <textarea
              id={`${name}-detalhe`}
              className="input"
              rows={2}
              maxLength={DETAIL_MAX}
              value={answer.detail}
              onChange={(e) => onChange({ ...answer, detail: e.target.value })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
