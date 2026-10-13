import { useEffect, useRef, useState } from 'react';
import { captureFrame, ImageError } from '../lib/images';
import { Dialog } from './Dialog';

interface Props {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
}

/**
 * Tirar foto com a webcam do computador. No celular/tablet não é usado: lá
 * o <input capture="environment"> abre o app de câmera nativo, que é melhor.
 * A permissão de câmera só é pedida quando o diálogo abre, e a câmera é
 * desligada ao fechar (ou ao desmontar).
 */
export function CameraCapture({ open, onClose, onCapture }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let current: MediaStream | null = null;

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { facingMode: 'environment', width: { ideal: 1600 }, height: { ideal: 1200 } },
      })
      .then((media) => {
        if (!active) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        current = media;
        setStream(media);
      })
      .catch((err: unknown) => {
        if (active) setError(describe(err));
      });

    return () => {
      active = false;
      current?.getTracks().forEach((track) => track.stop());
      setStream(null);
    };
  }, [open]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && stream) video.srcObject = stream;
  }, [stream]);

  // zera o estado ao fechar (e não no efeito de abrir) para a próxima abertura
  function close() {
    setError(null);
    setReady(false);
    onClose();
  }

  async function capture() {
    const video = videoRef.current;
    if (!video) return;
    try {
      const file = await captureFrame(video);
      onCapture(file);
      close();
    } catch (err) {
      setError(err instanceof ImageError ? err.message : 'Não foi possível capturar a foto.');
    }
  }

  return (
    <Dialog
      open={open}
      title="Tirar foto"
      onClose={close}
      actions={
        <>
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          {!error && (
            <button type="button" className="btn btn-primary" onClick={capture} disabled={!ready}>
              Capturar
            </button>
          )}
        </>
      }
    >
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : (
        <>
          {/* muted + playsInline: autoplay liberado em todo navegador */}
          <video
            ref={videoRef}
            className="camera__preview"
            autoPlay
            muted
            playsInline
            aria-label="Prévia da câmera"
            onLoadedMetadata={() => setReady(true)}
          />
          <p className="muted" style={{ fontSize: '0.85rem' }} aria-live="polite">
            {ready ? 'Enquadre e clique em Capturar.' : 'Abrindo a câmera…'}
          </p>
        </>
      )}
    </Dialog>
  );
}

function describe(err: unknown) {
  // DOMException pode vir de outro realm (iframe/jsdom), então não usamos instanceof
  const name = typeof err === 'object' && err !== null && 'name' in err ? String(err.name) : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'O navegador não liberou a câmera. Permita o acesso à câmera para este site ou escolha uma imagem salva.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Nenhuma câmera foi encontrada neste computador. Escolha uma imagem salva.';
  }
  if (name === 'NotReadableError') {
    return 'A câmera está em uso por outro programa. Feche-o e tente de novo.';
  }
  return 'Não foi possível abrir a câmera. Escolha uma imagem salva.';
}
