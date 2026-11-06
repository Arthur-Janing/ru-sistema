// Inteiro positivo lido de uma variável de ambiente, ou o padrão se ela
// estiver ausente, vazia ou inválida (avisa no log nesse último caso). Usado
// pelos limites ajustáveis sem mexer no código (ver backend/.env.example).
export function positiveIntFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    console.warn(`${name}="${raw}" inválido; usando o padrão ${fallback}.`);
    return fallback;
  }
  return value;
}
