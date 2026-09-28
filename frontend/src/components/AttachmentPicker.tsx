import { useState, type DragEvent } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import {
  hasTouchScreen,
  ImageError,
  MAX_ATTACHMENTS,
  prepareImage,
  type PreparedImage,
} from '../lib/images';

interface Props {
  value: PreparedImage[];
  onChange: (images: PreparedImage[]) => void;
  id: string;
}

/**
 * Anexar fotos à avaliação/denúncia em qualquer aparelho:
 * - celular/tablet: "Tirar foto" abre a câmera traseira direto
 *   (capture="environment") e "Escolher da galeria" abre as fotos salvas;
 * - computador: botão de arquivo + arrastar e soltar.
 * As imagens são reduzidas e perdem os metadados (GPS) no próprio aparelho
 * antes do envio — ver lib/images.ts.
 */
export function AttachmentPicker({ value, onChange, id }: Props) {
  const [touch] = useState(hasTouchScreen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const remaining = MAX_ATTACHMENTS - value.length;
  const full = remaining <= 0;

  async function addFiles(files: FileList | File[] | null) {
    const list = Array.from(files ?? []);
    if (list.length === 0) return;
    setError(null);

    // os botões ficam desabilitados enquanto prepara, então `value` não muda
    // no meio do caminho; a lista é acumulada aqui para somar vários arquivos
    let images = value;
    const accepted = list.slice(0, MAX_ATTACHMENTS - images.length);
    if (accepted.length < list.length) {
      setError(`Você pode anexar no máximo ${MAX_ATTACHMENTS} imagens.`);
    }

    setBusy(true);
    try {
      for (const file of accepted) {
        try {
          const image = await prepareImage(file);
          images = [...images, image];
          onChange(images);
        } catch (err) {
          setError(err instanceof ImageError ? err.message : 'Não foi possível usar esta imagem.');
        }
      }
    } finally {
      setBusy(false);
    }
  }

  function remove(imageId: string) {
    onChange(value.filter((image) => image.id !== imageId));
    setError(null);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!full) addFiles(e.dataTransfer.files);
  }

  const hintId = `${id}-dica`;

  return (
    <div className="attachments" aria-describedby={hintId}>
      <div
        className={`attachments__actions${!touch ? ' attachments__drop' : ''}${dragging ? ' attachments__drop--over' : ''}`}
        onDragOver={(e) => {
          if (touch || full) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={touch ? undefined : onDrop}
      >
        {touch && (
          <label className={`btn${full || busy ? ' btn--disabled' : ''}`}>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="visually-hidden"
              disabled={full || busy}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = ''; // permite escolher o mesmo arquivo de novo
              }}
            />
            <Camera size={18} aria-hidden="true" /> Tirar foto
          </label>
        )}
        <label className={`btn${full || busy ? ' btn--disabled' : ''}`}>
          <input
            id={id}
            type="file"
            accept="image/*"
            multiple
            className="visually-hidden"
            disabled={full || busy}
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <ImagePlus size={18} aria-hidden="true" />
          {touch ? 'Escolher da galeria' : 'Escolher imagem'}
        </label>
        {!touch && !full && (
          <span className="muted attachments__drop-text">ou arraste as imagens para cá</span>
        )}
      </div>

      <p id={hintId} className="muted" style={{ fontSize: '0.8rem' }}>
        Até {MAX_ATTACHMENTS} imagens. Evite fotografar o rosto de pessoas. A localização da foto é
        removida antes do envio.
      </p>

      <p className="visually-hidden" aria-live="polite">
        {busy ? 'Preparando imagem…' : `${value.length} de ${MAX_ATTACHMENTS} imagens anexadas`}
      </p>
      {busy && (
        <p className="muted" aria-hidden="true" style={{ fontSize: '0.85rem' }}>
          Preparando imagem…
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {value.length > 0 && (
        <ul className="attachments__list">
          {value.map((image, index) => (
            <li key={image.id} className="attachments__item">
              <img src={image.dataUrl} alt={`Imagem ${index + 1} anexada`} />
              <button
                type="button"
                className="attachments__remove"
                aria-label={`Remover imagem ${index + 1}`}
                onClick={() => remove(image.id)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
