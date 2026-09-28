import { describe, expect, it } from 'vitest';
import { detectImageType, MAX_ATTACHMENT_BYTES, parseAttachments } from './attachments';

// Imagens da avaliação/denúncia: o tipo vem dos bytes, não do que o cliente diz.

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);

const b64 = (buffer: Buffer) => buffer.toString('base64');

describe('detectImageType', () => {
  it('reconhece JPEG, PNG e WebP pelos primeiros bytes', () => {
    expect(detectImageType(JPEG)).toBe('image/jpeg');
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(WEBP)).toBe('image/webp');
  });

  it('recusa qualquer outra coisa (ex.: PDF, texto, SVG)', () => {
    expect(detectImageType(Buffer.from('%PDF-1.7'))).toBeNull();
    expect(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(detectImageType(Buffer.from('oi'))).toBeNull();
  });
});

describe('parseAttachments', () => {
  it('sem anexos é válido', () => {
    expect(parseAttachments(undefined)).toEqual({ ok: true, value: [] });
    expect(parseAttachments([])).toEqual({ ok: true, value: [] });
  });

  it('aceita base64 puro ou com prefixo data URL e decide o tipo pelos bytes', () => {
    const result = parseAttachments([
      { data: b64(JPEG) },
      { data: `data:image/jpeg;base64,${b64(PNG)}` }, // prefixo mente: é PNG
    ]);
    expect(result.ok && result.value.map((a) => [a.contentType, a.extension])).toEqual([
      ['image/jpeg', 'jpg'],
      ['image/png', 'png'],
    ]);
  });

  it('no máximo 3 imagens', () => {
    const four = Array.from({ length: 4 }, () => ({ data: b64(JPEG) }));
    expect(parseAttachments(four)).toMatchObject({ ok: false, error: /no máximo 3/ });
  });

  it('recusa arquivo que não é imagem, base64 inválido e arquivo grande demais', () => {
    expect(parseAttachments([{ data: b64(Buffer.from('%PDF-1.7')) }])).toMatchObject({
      ok: false,
      error: /JPEG, PNG ou WebP/,
    });
    expect(parseAttachments([{ data: '***não é base64***' }]).ok).toBe(false);
    expect(parseAttachments([{}]).ok).toBe(false);
    expect(parseAttachments('imagem').ok).toBe(false);

    const tooBig = Buffer.concat([JPEG, Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
    expect(parseAttachments([{ data: b64(tooBig) }])).toMatchObject({
      ok: false,
      error: /2 MB/,
    });
  });
});
