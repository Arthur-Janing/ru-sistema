import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth';
import { menuRouter } from './routes/menu';
import { reviewsRouter } from './routes/reviews';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/auth', authRouter);
app.use('/menu', menuRouter);
app.use('/reviews', reviewsRouter);

const PORT = process.env.PORT ?? 3333;

app.listen(PORT, () => {
  console.log(`API rodando em http://localhost:${PORT}`);
});
