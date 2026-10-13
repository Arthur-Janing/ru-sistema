import { AttachmentPicker } from '../../components/AttachmentPicker';
import { ChoiceGroup } from '../../components/ChoiceGroup';
import type { PreparedImage } from '../../lib/images';
import type { CommentKind } from '../../types';
import { COMMENT_MAX, REPORT_MIN } from './draft';

interface Props {
  kind: CommentKind;
  text: string;
  images: PreparedImage[];
  error?: string;
  onKindChange: (kind: CommentKind) => void;
  onTextChange: (text: string) => void;
  onImagesChange: (images: PreparedImage[]) => void;
}

// Fim da avaliação (passo 3): elogio/sugestão/comentário OU denúncia, com
// fotos opcionais nos dois casos. A denúncia exige descrição.
export function FinalNote({
  kind,
  text,
  images,
  error,
  onKindChange,
  onTextChange,
  onImagesChange,
}: Props) {
  const isReport = kind === 'denuncia';

  return (
    <section
      className={`panel step${isReport ? ' panel--report' : ''}`}
      aria-labelledby="final-titulo"
    >
      <div className="step__head">
        <span className="step__num" aria-hidden="true">
          3
        </span>
        <div className="step__text">
          <h2 id="final-titulo">Comentário ou denúncia</h2>
          <p className="muted">
            Opcional. Elogio, sugestão ou comentário — ou uma denúncia, com fotos se quiser.
          </p>
        </div>
      </div>

      <ChoiceGroup<CommentKind>
        name="tipo-texto"
        legend="O que você quer registrar? (opcional)"
        value={kind}
        onChange={onKindChange}
        options={[
          { value: 'comentario', label: 'Elogio, sugestão ou comentário' },
          { value: 'denuncia', label: 'Denúncia' },
        ]}
      />

      <div className="field">
        <label htmlFor="comentario">
          {isReport ? (
            <>
              Descreva a denúncia
              <span className="required-mark" aria-hidden="true">
                {' '}
                *
              </span>
              <span className="visually-hidden"> (obrigatório)</span>
            </>
          ) : (
            'Seu comentário (opcional)'
          )}
        </label>
        <textarea
          id="comentario"
          className="input"
          rows={isReport ? 5 : 3}
          maxLength={COMMENT_MAX}
          value={text}
          placeholder={isReport ? 'O que aconteceu, onde e quando?' : undefined}
          aria-describedby={`comentario-aviso${error ? ' comentario-erro' : ''}`}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onTextChange(e.target.value)}
        />
        {error && (
          <p id="comentario-erro" className="error-text">
            {error}
          </p>
        )}
        <span className="field__count">
          {text.length}/{COMMENT_MAX}
          {isReport && text.trim().length < REPORT_MIN ? ` · mínimo ${REPORT_MIN}` : ''}
        </span>
      </div>

      <div className="field">
        <label htmlFor="anexos">Fotos (opcional)</label>
        <AttachmentPicker id="anexos" value={images} onChange={onImagesChange} />
      </div>

      <p id="comentario-aviso" className="field__hint">
        {isReport
          ? 'A denúncia vai para a equipe que acompanha o RU (CIAE) e continua anônima. '
          : 'Não escreva dados pessoais. '}
        Casos que exigem apuração formal — como assédio, discriminação ou irregularidades graves —
        devem ser registrados na{' '}
        <a href="https://ouvidoria.ufsc.br" target="_blank" rel="noreferrer">
          Ouvidoria da UFSC
        </a>
        .
      </p>
    </section>
  );
}
