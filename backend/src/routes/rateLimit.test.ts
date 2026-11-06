import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import app from '../index';

// Rate limiting (RNF Segurança — ver middleware/rateLimit.ts). Fica num
// arquivo próprio porque o contador do limiter vive na memória do módulo:
// cada arquivo de teste do vitest carrega o app do zero, então o estado não
// vaza entre este arquivo e o authorization.test.ts.

vi.hoisted(() => {
  process.env.VERCEL = '1';
  // limite por hora baixo só neste arquivo, pra não precisar de 500 envios;
  // o padrão (500) é conferido em rateLimitDefaults.test.ts
  process.env.EVALUATIONS_PER_IP_PER_HOUR = '5';
});

vi.mock('../lib/supabase', () => {
  // sem perguntas cadastradas: todo envio vira 400, o que basta aqui — o
  // limiter conta a requisição antes de qualquer validação.
  const builder: Record<string, unknown> = {};

  for (const method of ['select', 'eq', 'order']) {
    builder[method] = () => builder;
  }
  builder.maybeSingle = async () => ({ data: null, error: null });
  builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });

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

describe('evaluationsLimiter (POST /evaluations, RF14 anônimo)', () => {
  it('respeita EVALUATIONS_PER_IP_PER_HOUR: libera 5 e barra a 6ª com 429', async () => {
    const evaluation = { mealDate: '2026-09-10', meal: 'almoco', answers: [] };

    for (let n = 1; n <= 5; n += 1) {
      const res = await request(app).post('/evaluations').send(evaluation);
      expect(res.status, `avaliação ${n}`).not.toBe(429);
    }

    const blocked = await request(app).post('/evaluations').send(evaluation);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: 'Muitas avaliações enviadas. Tente novamente mais tarde.',
    });
    expect(blocked.headers['ratelimit-limit']).toBe('5');
  });
});
