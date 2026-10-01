import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth';
import { menuRouter } from './routes/menu';
import { evaluationsRouter } from './routes/evaluations';
import { questionsRouter } from './routes/questions';
import { notificationsRouter } from './routes/notifications';

const app = express();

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

app.use(cors({ origin: allowedOrigins }));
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
app.use('/notifications', notificationsRouter);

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
