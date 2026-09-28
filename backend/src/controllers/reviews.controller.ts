import { Request, Response } from 'express';
import * as reviewsService from '../services/reviews.service';
import { handleServiceError } from '../utils/service-error';
import { isValidDate, isValidMeal, isValidRating } from '../utils/validation';

// RF05/RF06/RF07/RF08/RF14 — envia uma avaliação (café da manhã, almoço ou jantar).
// Pública: não exige login (avaliação anônima é um requisito, RF14).
// Se vier um token válido no header, associa o user_id; se anonymous=true,
// ignora o user_id mesmo que o usuário esteja autenticado.
export async function create(req: Request, res: Response) {
  const { date, meal, rating, comment, anonymous } = req.body ?? {};

  if (!isValidDate(date)) {
    return res.status(400).json({ error: 'date é obrigatório no formato YYYY-MM-DD' });
  }

  if (!isValidMeal(meal)) {
    return res
      .status(400)
      .json({ error: "meal é obrigatório e deve ser 'cafe', 'almoco' ou 'jantar'" });
  }

  if (!isValidRating(rating)) {
    return res.status(400).json({ error: 'rating é obrigatório e deve ser um inteiro de 1 a 5' });
  }

  const isAnonymous = anonymous === true;
  const userId = isAnonymous
    ? null
    : await reviewsService.resolveUserIdFromToken(req.headers.authorization);

  try {
    const review = await reviewsService.createReview(
      { date, meal, rating, comment, anonymous },
      userId
    );
    return res.status(201).json(review);
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF09/RF10 — lista todas as avaliações para o dashboard gerencial. Só admin.
export async function list(_req: Request, res: Response) {
  try {
    return res.json(await reviewsService.listReviews());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF09/RF11 — médias de nota por data/refeição, para os gráficos estatísticos. Só admin.
export async function summary(_req: Request, res: Response) {
  try {
    return res.json(await reviewsService.getReviewsSummary());
  } catch (err) {
    return handleServiceError(res, err);
  }
}

// RF13 — exporta todas as avaliações em CSV para download. Só admin.
export async function exportCsv(_req: Request, res: Response) {
  try {
    const { csv, filename } = await reviewsService.exportReviewsCsv();

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (err) {
    return handleServiceError(res, err);
  }
}
