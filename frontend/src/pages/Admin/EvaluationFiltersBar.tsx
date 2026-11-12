import { REPORT_TREATMENT_OPTIONS } from '../../lib/evaluation';
import { MEAL_LABELS, MEALS } from '../../lib/meals';
import type {
  CommentKind,
  EvaluationFilters,
  Meal,
  Question,
  ReportTreatmentStatus,
} from '../../types';
import { activePreset, PERIOD_PRESETS, presetPeriod } from './filters';

interface Props {
  filters: EvaluationFilters;
  onChange: (filters: EvaluationFilters) => void;
  questions: Question[];
  // o dashboard não filtra por motivo (mostra todos); o histórico sim
  showReason?: boolean;
  // atalhos de período (Hoje, 7, 15, 30 dias, Todos) acima dos campos De/Até
  showPresets?: boolean;
}

// Filtros do painel (RF09/RF10/RF16): período da refeição, refeição,
// indicador e motivo — numa linha só, acima dos resultados.
export function EvaluationFiltersBar({
  filters,
  onChange,
  questions,
  showReason = true,
  showPresets = false,
}: Props) {
  const selectedQuestion = questions.find((q) => q.id === filters.questionId);
  const currentPreset = showPresets ? activePreset(filters) : null;

  // min/max no <input type="date"> não impedem digitar; se "De" passar de
  // "Até" (ou vice-versa), arrasta a outra ponta junto em vez de mandar um
  // período invertido que a API recusa com 400.
  function changeFrom(from: string) {
    onChange({ ...filters, from, to: filters.to < from ? from : filters.to });
  }
  function changeTo(to: string) {
    onChange({ ...filters, to, from: filters.from > to ? to : filters.from });
  }

  return (
    <div className="filters-bar" role="group" aria-label="Filtros">
      {showPresets && (
        <div className="filters-bar__presets">
          <span className="field__label" id="filtro-periodo-rotulo">
            Período
          </span>
          <div
            className="segmented segmented--compact segmented--wrap"
            role="group"
            aria-labelledby="filtro-periodo-rotulo"
          >
            {PERIOD_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={currentPreset === preset.id}
                title={
                  preset.id === 'todos' ? 'Os últimos 12 meses (o máximo da consulta)' : undefined
                }
                onClick={() => onChange({ ...filters, ...presetPeriod(preset.days) })}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="field">
        <label htmlFor="filtro-de">De</label>
        <input
          id="filtro-de"
          type="date"
          className="input"
          value={filters.from}
          max={filters.to}
          onChange={(e) => e.target.value && changeFrom(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="filtro-ate">Até</label>
        <input
          id="filtro-ate"
          type="date"
          className="input"
          value={filters.to}
          min={filters.from}
          onChange={(e) => e.target.value && changeTo(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="filtro-refeicao">Refeição</label>
        <select
          id="filtro-refeicao"
          className="input"
          value={filters.meal ?? ''}
          onChange={(e) =>
            onChange({ ...filters, meal: (e.target.value || undefined) as Meal | undefined })
          }
        >
          <option value="">Todas</option>
          {MEALS.map((meal) => (
            <option key={meal} value={meal}>
              {MEAL_LABELS[meal]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="filtro-indicador">Indicador</label>
        <select
          id="filtro-indicador"
          className="input"
          value={filters.questionId ?? ''}
          onChange={(e) =>
            onChange({ ...filters, questionId: e.target.value || undefined, reasonId: undefined })
          }
        >
          <option value="">Todos</option>
          {questions.map((q) => (
            <option key={q.id} value={q.id}>
              {q.dimension}
              {q.active ? '' : ' (desativado)'}
            </option>
          ))}
        </select>
      </div>
      {/* field--wide: linha inteira no celular (o texto da opção não cabe em meia) */}
      <div className="field field--wide">
        <label htmlFor="filtro-tipo">Comentário / denúncia</label>
        <select
          id="filtro-tipo"
          className="input"
          value={filters.commentKind ?? ''}
          onChange={(e) =>
            onChange({
              ...filters,
              commentKind: (e.target.value || undefined) as CommentKind | undefined,
              // a situação só existe para denúncias
              treatmentStatus: e.target.value === 'denuncia' ? filters.treatmentStatus : undefined,
            })
          }
        >
          <option value="">Todas as avaliações</option>
          <option value="denuncia">Só com denúncia</option>
          <option value="comentario">Só com comentário</option>
        </select>
      </div>
      {filters.commentKind === 'denuncia' && (
        <div className="field field--wide">
          <label htmlFor="filtro-situacao">Situação da denúncia</label>
          <select
            id="filtro-situacao"
            className="input"
            value={filters.treatmentStatus ?? ''}
            onChange={(e) =>
              onChange({
                ...filters,
                treatmentStatus: (e.target.value || undefined) as ReportTreatmentStatus | undefined,
              })
            }
          >
            <option value="">Todas</option>
            {REPORT_TREATMENT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {showReason && (
        <div className="field field--wide">
          <label htmlFor="filtro-motivo">Motivo</label>
          <select
            id="filtro-motivo"
            className="input"
            value={filters.reasonId ?? ''}
            disabled={!selectedQuestion || selectedQuestion.reasons.length === 0}
            onChange={(e) => onChange({ ...filters, reasonId: e.target.value || undefined })}
          >
            <option value="">{selectedQuestion ? 'Todos' : 'Escolha um indicador'}</option>
            {selectedQuestion?.reasons.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
