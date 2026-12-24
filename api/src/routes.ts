import { Router } from 'express';
import { prisma } from './lib/prisma.js';
import { requireAuth } from './middleware/auth.js';
import { apiRateLimit, authRateLimit } from './middleware/rate-limit.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { balanceRouter } from './modules/balances/balance.routes.js';
import { billRouter } from './modules/bills/bill.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { debtRouter } from './modules/debts/debt.routes.js';
import { goalRouter } from './modules/goals/goal.routes.js';
import { householdRouter } from './modules/households/household.routes.js';
import { incomeRouter } from './modules/incomes/income.routes.js';
import { transactionRouter } from './modules/transactions/transaction.routes.js';
import { asyncHandler } from './shared/async-handler.js';

export const router = Router();

router.get('/health/live', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

router.get(
  '/health/ready',
  asyncHandler(async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ready', database: 'connected', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'disconnected', timestamp: new Date().toISOString() });
    }
  }),
);

router.use('/auth', authRateLimit, authRouter);
router.use(apiRateLimit, requireAuth);
router.use('/household', householdRouter);
router.use('/balances', balanceRouter);
router.use('/incomes', incomeRouter);
router.use('/transactions', transactionRouter);
router.use('/goals', goalRouter);
router.use('/debts', debtRouter);
router.use('/bills', billRouter);
router.use('/dashboard', dashboardRouter);
