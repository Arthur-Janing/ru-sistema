import { randomInt } from 'node:crypto';

// RF08/RF14 — código de acompanhamento da denúncia, mostrado uma única vez a
// quem denunciou. Alfabeto de Crockford (sem I, L, O, U): ninguém confunde
// 0 com O ou 1 com I ao copiar de um papel. 12 símbolos = 60 bits — com o
// limite de taxa da rota de consulta, adivinhar o de outra pessoa não é
// viável. No banco fica só o HMAC (dedupe.ts, trackingHash).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 12;

export function generateTrackingCode(): string {
  let code = '';
  for (let i = 0; i < LENGTH; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

// Como é exibido: K7Q2-MX9P-4T0B
export function formatTrackingCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

// O que a pessoa digita volta ao formato guardado: maiúsculas, sem traços
// nem espaços, O→0 e I/L→1 (os enganos comuns). null = não é um código.
export function normalizeTrackingCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== LENGTH) return null;
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}
