import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import app from '../index';

// Padrão do limite por hora de POST /evaluations sem variável de ambiente.
// Arquivo separado de rateLimit.test.ts porque aquele baixa o limite por
// variável e o valor é lido quando o módulo carrega.

vi.hoisted(() => {
  process.env.VERCEL = '1';
  delete process.env.EVALUATIONS_PER_IP_PER_HOUR;
});

vi.mock('../lib/supabase', () => {
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order']) {
    builder[method] = () => builder;
  }
  builder.maybeSingle = async () => ({ data: null, error: null });
  builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return {
    supabase: { from: () => builder, auth: { getUser: async () => ({ data: {}, error: null }) } },
    createUserAuthClient: () => ({ auth: {} }),
  };
});

describe('evaluationsLimiter — padrão', () => {
  // O Wi-Fi do campus sai por um IP só: o padrão precisa caber o pico do
  // almoço do RU inteiro, não 20 pessoas (valor antigo).
  it('sem EVALUATIONS_PER_IP_PER_HOUR, aceita 500 avaliações por hora por IP', async () => {
    const res = await request(app)
      .post('/evaluations')
      .send({ mealDate: '2026-09-10', meal: 'almoco', answers: [] });

    expect(res.status).not.toBe(429);
    expect(res.headers['ratelimit-limit']).toBe('500');
    expect(res.headers['ratelimit-remaining']).toBe('499');
  });
});
