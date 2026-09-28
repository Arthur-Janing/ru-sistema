// Imagens anexadas à avaliação/denúncia (RF08). Chegam em base64 no JSON de
// POST /evaluations, já reduzidas no aparelho (frontend/src/lib/images.ts).
// O tipo é decidido pelos bytes do arquivo ("magic number"), nunca pelo que
// o cliente declara — um arquivo qualquer renomeado para .jpg é recusado.

export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // igual ao limite do bucket

export type AttachmentType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ParsedAttachment {
  contentType: AttachmentType;
  extension: 'jpg' | 'png' | 'webp';
  buffer: Buffer;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function detectImageType(buffer: Buffer): ParsedAttachment['contentType'] | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const EXTENSIONS: Record<AttachmentType, ParsedAttachment['extension']> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

type Result = { ok: true; value: ParsedAttachment[] } | { ok: false; error: string };

/**
 * Valida a lista `attachments` do body: no máximo 3 itens, cada um
 * { data: base64 } (aceita também o prefixo "data:image/...;base64,"), com
 * até 2 MB depois de decodificado e conteúdo JPEG, PNG ou WebP de verdade.
 */
export function parseAttachments(raw: unknown): Result {
  if (raw === undefined || raw === null) return { ok: true, value: [] };

  if (!Array.isArray(raw)) {
    return { ok: false, error: 'attachments deve ser uma lista' };
  }
  if (raw.length > MAX_ATTACHMENTS) {
    return { ok: false, error: `Envie no máximo ${MAX_ATTACHMENTS} imagens` };
  }

  const parsed: ParsedAttachment[] = [];

  for (const [index, item] of raw.entries()) {
    const label = `Imagem ${index + 1}`;
    const data = (item as { data?: unknown } | null)?.data;

    if (typeof data !== 'string') {
      return { ok: false, error: `${label}: conteúdo ausente` };
    }

    const base64 = data.replace(/^data:[^;,]+;base64,/, '');
    // base64 de 2 MB tem ~2,8 M caracteres; corta antes de decodificar
    if (base64.length > Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 4 || !BASE64.test(base64)) {
      return { ok: false, error: `${label}: arquivo grande demais ou inválido (máx. 2 MB)` };
    }

    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_ATTACHMENT_BYTES) {
      return { ok: false, error: `${label}: arquivo grande demais ou inválido (máx. 2 MB)` };
    }

    const contentType = detectImageType(buffer);
    if (!contentType) {
      return { ok: false, error: `${label}: envie uma foto em JPEG, PNG ou WebP` };
    }

    parsed.push({ contentType, extension: EXTENSIONS[contentType], buffer });
  }

  return { ok: true, value: parsed };
}
