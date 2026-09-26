import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import app from '../index';

// Rate limiting (RNF Segurança — ver middleware/rateLimit.ts). Fica num
// arquivo próprio porque o contador do limiter vive na memória do módulo:
// cada arquivo de teste do vitest carrega o app do zero, então o estado não
// vaza entre este arquivo e o authorization.test.ts.

vi.hoisted(() => {
  process.env.VERCEL = '1';
});

vi.mock('../lib/supabase', () => {
  const insertedReview = { data: { id: 'registro-1' }, error: null };
  const builder: Record<string, unknown> = {};

  for (const method of ['select', 'insert']) {
    builder[method] = () => builder;
  }
  builder.single = async () => insertedReview;

  return {
    supabase: { from: () => builder, auth: { getUser: async () => ({ data: {}, error: null }) } },
    createUserAuthClient: () => ({
      auth: {
        signInWithPassword: async () => ({
          data: { session: null, user: null },
          error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
        }),
      },
    }),
  };
});

describe('authLimiter (login/cadastro/recuperação de senha)', () => {
  it('libera 10 tentativas de login e barra a 11ª com 429', async () => {
    const credentials = { email: 'alguem@example.com', password: 'senha-errada' };

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const res = await request(app).post('/auth/login').send(credentials);
      expect(res.status, `tentativa ${attempt}`).toBe(401);
    }

    const blocked = await request(app).post('/auth/login').send(credentials);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: 'Muitas tentativas. Tente novamente em alguns minutos.',
    });
    expect(blocked.headers['ratelimit-limit']).toBe('10');
  });
});

describe('reviewsLimiter (POST /reviews, RF14 anônimo)', () => {
  it('libera 20 avaliações por hora e barra a 21ª com 429', async () => {
    const review = { date: '2026-09-10', meal: 'almoco', rating: 4, anonymous: true };

    for (let n = 1; n <= 20; n += 1) {
      const res = await request(app).post('/reviews').send(review);
      expect(res.status, `avaliação ${n}`).toBe(201);
    }

    const blocked = await request(app).post('/reviews').send(review);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: 'Muitas avaliações enviadas. Tente novamente mais tarde.',
    });
  });
});
