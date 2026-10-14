import { Download } from 'lucide-react';
import type { EvaluationRow } from '../../types';

// RF08/LGPD — imagens anexadas a uma avaliação/denúncia: miniatura que abre
// em tamanho real e link para baixar (a CIAE pediu poder guardar a foto),
// ambos por URL assinada e temporária. Usado no Histórico e em Denúncias.
export function EvaluationAttachments({
  attachments,
}: {
  attachments: EvaluationRow['attachments'];
}) {
  if (attachments.length === 0) return null;
  return (
    <ul className="evaluation-item__photos" aria-label="Imagens anexadas">
      {attachments.map((attachment, index) =>
        attachment.url ? (
          <li key={attachment.id}>
            <a
              href={attachment.url}
              target="_blank"
              rel="noreferrer"
              className="evaluation-item__photo-view"
            >
              <img
                src={attachment.url}
                alt={`Imagem ${index + 1} anexada — abrir em tamanho real`}
                loading="lazy"
              />
            </a>
            {attachment.downloadUrl && (
              <a
                href={attachment.downloadUrl}
                download
                className="evaluation-item__photo-download"
                aria-label={`Baixar imagem ${index + 1}`}
              >
                <Download size={14} /> Baixar
              </a>
            )}
          </li>
        ) : (
          <li key={attachment.id} className="muted">
            Imagem {index + 1} indisponível
          </li>
        )
      )}
    </ul>
  );
}
