import { Router } from 'express';
import { pool } from '../db/pool.js';
import { idParam } from '../lib/validate.js';

// Payments are created and listed under a subscription:
//   POST /subscriptions/:id/payments   GET /subscriptions/:id/payments
// This router only handles undoing one:
//   DELETE /payments/:id  -> "un-mark as paid"

export const paymentsRouter = Router();

paymentsRouter.delete('/:id', async (req, res) => {
  const result = await pool.query('DELETE FROM payments WHERE id = $1 RETURNING *', [idParam(req)]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Payment not found' });
    return;
  }
  res.json({ deleted: { ...result.rows[0], currency: result.rows[0].currency.trim() } });
});
