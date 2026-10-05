import { createHash, createHmac } from 'node:crypto';

// Chave anti-duplicidade da avaliação (RF14 + LGPD): em vez de guardar quem
// avaliou, guardamos um HMAC do id do aparelho (ou da conta, se logado). O
// mesmo aparelho/conta gera sempre a mesma chave — o banco barra uma segunda
// avaliação da mesma refeição —, mas sem o segredo não dá para voltar ao id.
//
// Segredo: EVALUATION_HASH_SECRET, se definido; senão, derivado da service
// role key (que já é segredo do backend), para não exigir uma variável nova
// no deploy. Trocar o segredo "zera" a deduplicação das avaliações antigas.
function secret(): string {
  const explicit = process.env.EVALUATION_HASH_SECRET;
  if (explicit) return explicit;

  return createHash('sha256')
    .update(`ru-avaliacao:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''}`)
    .digest('hex');
}

export function dedupeKey(source: { userId: string } | { deviceId: string }): string {
  const [prefix, value] = 'userId' in source ? ['u', source.userId] : ['d', source.deviceId];

  const digest = createHmac('sha256', secret()).update(`${prefix}:${value}`).digest('base64url');
  return `${prefix}:${digest}`;
}

// Limite de avaliações por IP por dia (RF14 + LGPD): mesma lógica do
// dedupeKey acima, mas pro endereço IP — nunca gravado em texto puro, só
// este HMAC. Complementa o dedupeKey (1 avaliação por refeição por
// aparelho/conta): o limite por IP é por dia, independente da refeição, e
// cobre o caso de alguém limpar o navegador ou trocar de aparelho.
export function ipHashKey(ip: string): string {
  const digest = createHmac('sha256', secret()).update(`ip:${ip}`).digest('base64url');
  return `ip:${digest}`;
}
