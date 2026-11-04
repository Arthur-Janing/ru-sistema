import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth';
import { menuRouter } from './routes/menu';
import { evaluationsRouter } from './routes/evaluations';
import { questionsRouter } from './routes/questions';
import { answerTypesRouter } from './routes/answer-types';
import { notificationsRouter } from './routes/notifications';
import { auditLogRouter } from './routes/audit-log';
import { productionRouter } from './routes/production';
import { commentThemesRouter } from './routes/comment-themes';
import { dishesRouter } from './routes/dishes';
import { securityHeaders } from './middleware/securityHeaders';

const app = express();

// "X-Powered-By: Express" só ajuda quem procura uma versão vulnerável.
app.disable('x-powered-by');
app.use(securityHeaders);

// Na Vercel (e atrás de qualquer proxy reverso) a requisição chega ao
// processo Node com o IP do proxy, não do cliente real — o IP de verdade
// vem no header X-Forwarded-For. "trust proxy" avisa o Express (e o
// express-rate-limit, que lê req.ip) pra confiar nesse header em vez de
// aplicar o limite de taxa ao proxy inteiro. Seguro aqui porque só
// confiamos no primeiro proxy (a própria Vercel), não em qualquer header
// que o cliente mande.
app.set('trust proxy', 1);

// Origens do frontend autorizadas a chamar a API, via ALLOWED_ORIGINS (lista
// separada por vírgula). Padrão de desenvolvimento: só o Vite dev server
// (localhost:5173). Em produção, configurar com a(s) URL(s) real(is) do
// frontend implantado (ver backend/.env.example).
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// X-Truncated: CSV cortado no teto de linhas (o painel lê para avisar)
app.use(cors({ origin: allowedOrigins, exposedHeaders: ['X-Truncated'] }));
// POST /evaluations leva até 3 imagens em base64 (já reduzidas no aparelho,
// máx. 2 MB cada — ver utils/attachments.ts), então aceita um corpo maior só
// nessa rota; o resto da API continua com o limite padrão de 100 KB. O
// primeiro parser que ler o corpo marca a requisição e o segundo a ignora.
app.use('/evaluations', express.json({ limit: '9mb' }));
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/auth', authRouter);
app.use('/menu', menuRouter);
app.use('/evaluations', evaluationsRouter);
app.use('/questions', questionsRouter);
app.use('/answer-types', answerTypesRouter);
app.use('/notifications', notificationsRouter);
app.use('/audit-log', auditLogRouter);
app.use('/production', productionRouter);
app.use('/comment-themes', commentThemesRouter);
app.use('/dishes', dishesRouter);

// Rota inexistente: JSON como o resto da API, não a página HTML padrão.
app.use((_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada' });
});

// Erros que acontecem antes dos controllers (JSON malformado no body, corpo
// acima do limite, falha inesperada num middleware) caíam no handler padrão
// do Express, que responde HTML — o frontend lê `error` do JSON e mostrava a
// mensagem genérica "Erro 400 ao acessar ...". Mantém o status (400/413...)
// e devolve { error } como todas as outras respostas.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const { status, type } = (err ?? {}) as { status?: number; type?: string };

  if (type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Corpo da requisição não é um JSON válido' });
  }
  if (type === 'entity.too.large') {
    return res.status(413).json({ error: 'Corpo da requisição grande demais' });
  }
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return res.status(status).json({ error: 'Requisição inválida' });
  }

  console.error('Erro inesperado:', err);
  return res.status(500).json({ error: 'Erro inesperado' });
});

const PORT = process.env.PORT ?? 3333;

// Na Vercel (zero-config Express: https://vercel.com/docs/frameworks/backend/express),
// a variável VERCEL é definida automaticamente no ambiente de build/runtime.
// Lá o app roda como Vercel Function a partir do "export default app" abaixo
// — chamar app.listen() não faz sentido nesse ambiente (não há porta fixa
// para escutar) e é evitado. Localmente (npm run dev / ts-node-dev)
// continuamos escutando numa porta, como antes.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`API rodando em http://localhost:${PORT}`);
  });
}

export default app;
