// Preparo das fotos anexadas à avaliação/denúncia, no próprio aparelho,
// antes do envio:
// - reduz para no máximo MAX_SIDE px no lado maior (foto de celular tem 5–12 MB;
//   reduzida fica com ~200–500 KB, o que importa em internet móvel);
// - corrige a orientação (foto "deitada" do celular) ao desenhar no canvas;
// - regrava como JPEG, o que DESCARTA os metadados EXIF — inclusive a
//   localização GPS da foto e o modelo do aparelho (anonimato/LGPD).
// O backend confere de novo o tipo e o tamanho (backend/src/utils/attachments.ts).

export const MAX_ATTACHMENTS = 3;
export const MAX_SIDE = 1600;
export const MAX_BYTES = 2 * 1024 * 1024; // limite do backend/bucket
const MAX_INPUT_BYTES = 30 * 1024 * 1024; // recusa antes de tentar abrir arquivos absurdos

export interface PreparedImage {
  id: string;
  dataUrl: string; // data:image/jpeg;base64,... — vai no JSON e serve de prévia
  bytes: number;
}

/** Dimensões que cabem em max × max mantendo a proporção (nunca amplia). */
export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export class ImageError extends Error {}

async function decode(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  // createImageBitmap respeita a orientação EXIF com imageOrientation
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // alguns navegadores não decodificam certos formatos aqui; tenta <img>
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
  } catch {
    throw new ImageError(
      'Não foi possível abrir esta imagem neste aparelho. Tente uma foto em JPEG ou PNG.'
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

function toDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    throw new ImageError(`"${file.name}" não é uma imagem.`);
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new ImageError(`"${file.name}" é grande demais (máx. 30 MB).`);
  }

  const source = await decode(file);
  const { width, height } = fitWithin(source.width, source.height);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new ImageError('Este navegador não conseguiu processar a imagem.');

  // fundo branco: PNG com transparência viraria preto no JPEG
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  if ('close' in source && typeof source.close === 'function') source.close();

  let blob = await toBlob(canvas, 0.82);
  if (blob && blob.size > MAX_BYTES) blob = await toBlob(canvas, 0.6);
  if (!blob || blob.size > MAX_BYTES) {
    throw new ImageError('Não foi possível reduzir a imagem para menos de 2 MB.');
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    dataUrl: await toDataUrl(blob),
    bytes: blob.size,
  };
}

/**
 * Aparelho com tela de toque (celular, tablet, notebook touch)? Nesses
 * mostramos "Tirar foto" (abre a câmera direto) e "Escolher da galeria". Em
 * computador só com mouse, "Tirar foto" abriria o seletor de arquivos igual,
 * então mostramos um botão de arquivo e a área de arrastar e soltar.
 */
export function hasTouchScreen() {
  try {
    return window.matchMedia('(any-pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/**
 * Computador com webcam? Aí "Tirar foto" abre a nossa tela de câmera
 * (components/CameraCapture.tsx) via getUserMedia, já que o navegador de
 * computador ignora o `capture` do <input type="file">.
 */
export function hasCamera() {
  return (
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

/** Congela o quadro atual do <video> da webcam num arquivo JPEG. */
export function captureFrame(video: HTMLVideoElement): Promise<File> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.width > 0 ? canvas.getContext('2d') : null;
    if (!context) {
      reject(new ImageError('A câmera ainda não está pronta. Tente de novo.'));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new ImageError('Não foi possível capturar a foto.'));
          return;
        }
        resolve(new File([blob], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92
    );
  });
}
