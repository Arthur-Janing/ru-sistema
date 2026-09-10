import { Meal } from './menu';

// Tipos ligados a Review (RF05/RF06/RF07/RF08/RF09/RF11/RF13/RF14).
// Espelha a tabela public.reviews (ver sql/003_create_reviews.sql).

export interface Review {
  id: string;
  date: string;
  meal: Meal;
  rating: number;
  comment: string | null;
  anonymous: boolean;
  user_id: string | null;
  created_at: string;
}

// Payload aceito em POST /reviews.
export interface CreateReviewInput {
  date: string;
  meal: Meal;
  rating: number;
  comment?: string | null;
  anonymous?: boolean;
}

// Linha agregada usada no dashboard/gráficos (RF09/RF11).
export interface ReviewSummary {
  date: string;
  meal: Meal;
  averageRating: number;
  count: number;
}
