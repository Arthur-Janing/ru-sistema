import { describe, expect, it } from 'vitest';
import { urlBase64ToUint8Array } from './push';

// RF15 — a chave pública VAPID chega do backend em base64url (sem padding) e
// o PushManager.subscribe pede os bytes.

// btoa (API do navegador) em vez de Buffer: o frontend é tipado só com os
// tipos do DOM, Buffer quebraria o tsc do build.
function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

describe('urlBase64ToUint8Array', () => {
  it('decodifica base64url sem padding', () => {
    const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i * 37) % 256);
    const base64Url = toBase64Url(bytes);
    expect(base64Url).not.toMatch(/[=+/]/);

    expect(Array.from(urlBase64ToUint8Array(base64Url))).toEqual(Array.from(bytes));
  });

  it('aceita - e _ do alfabeto base64url', () => {
    // 0xfb 0xff 0xbf -> "-_-_" em base64url ("+/+/" em base64)
    expect(Array.from(urlBase64ToUint8Array('-_-_'))).toEqual([0xfb, 0xff, 0xbf]);
  });
});
