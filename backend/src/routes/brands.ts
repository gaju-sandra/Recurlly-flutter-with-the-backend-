import { Router } from 'express';
import { z } from 'zod';
import { BRANDS } from '../data/brands.js';
import { parse } from '../lib/validate.js';

// GET /brands                    -> every brand, A to Z
// GET /brands?q=net              -> brands whose name contains "net" (names starting with it first)
// GET /brands?category=Music     -> only that category
// GET /brands/categories         -> the list of categories

export const brandsRouter = Router();

const query = z.object({
  q: z.string().trim().optional(),
  category: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

brandsRouter.get('/', (req, res) => {
  const { q, category, limit } = parse(query, req.query);
  const needle = q?.toLowerCase() ?? '';
  const results = BRANDS.filter(
    (b) =>
      (!needle || b.name.toLowerCase().includes(needle)) &&
      (!category || b.category.toLowerCase() === category.toLowerCase()),
  ).sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
    const bStarts = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
    return aStarts - bStarts || a.name.localeCompare(b.name);
  });
  res.json(results.slice(0, limit));
});

brandsRouter.get('/categories', (req, res) => {
  res.json([...new Set(BRANDS.map((b) => b.category))].sort());
});
