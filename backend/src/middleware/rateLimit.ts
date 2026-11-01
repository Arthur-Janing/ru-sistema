import rateLimit from 'express-rate-limit';

// RNF Segurança — limite de taxa nas rotas mais expostas a abuso: força
// bruta de login/cadastro/redefinição de senha, e spam de avaliações (RF14
// aceita envio anônimo, sem exigir login). A chave anti-duplicidade por
// aparelho/conta (utils/dedupe.ts) barra a repetição da mesma refeição; este
// limite barra o volume. Nenhum RF pede isso, mas deixar
// essas rotas sem nenhum limite é um buraco real de robustez.
//
// Store em memória (padrão da lib): o limite é por instância do processo,
// não distribuído entre múltiplas instâncias serverless da Vercel — numa
// escala maior isso pediria um store compartilhado (ex.: Redis/Upstash),
// mas já corta scripts simples de abuso, suficiente para o MVP.

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
});

export const evaluationsLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hora
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas avaliações enviadas. Tente novamente mais tarde.' },
});

// RF15 — inscrição de aparelho para push também é aberta (sem login). Um
// aparelho de verdade se inscreve uma vez e só repete se o navegador renovar
// as chaves; o limite barra script enchendo push_subscriptions.
export const pushSubscriptionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hora
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas. Tente novamente mais tarde.' },
});

// RF08/RF14 — consulta pública da denúncia pelo código. O código tem 60 bits;
// o limite garante que tentar adivinhar o de outra pessoa não chega a lugar
// nenhum, sem atrapalhar quem confere a própria algumas vezes por dia.
export const trackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas consultas. Tente novamente em alguns minutos.' },
});
