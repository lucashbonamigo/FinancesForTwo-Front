import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { MovementSource, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { applyBalanceMovement, createBalanceDelta } from '../../services/balance.service.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeHousehold, serializeMovement } from '../../shared/serializers.js';
import { paginationMeta, paginationSchema } from '../../shared/validation.js';

export const balanceRouter = Router();

const signedMoneySchema = z.coerce.number().finite().min(-9_999_999_999.99).max(9_999_999_999.99).transform(
  (value) => Math.round(value * 100) / 100,
);

const adjustmentSchema = z
  .object({
    lucasDelta: signedMoneySchema.default(0),
    stefaniDelta: signedMoneySchema.default(0),
    reason: z.string().trim().min(3).max(255),
  })
  .strict()
  .refine((input) => input.lucasDelta !== 0 || input.stefaniDelta !== 0, {
    message: 'Informe ao menos um ajuste diferente de zero.',
  });

const sourceSchema = z.enum([
  'OPENING_BALANCE',
  'MANUAL_ADJUSTMENT',
  'INCOME',
  'GOAL_CONTRIBUTION',
  'DEBT_PAYMENT',
  'BILL',
  'TRANSACTION',
]);

const listSchema = paginationSchema.extend({
  source: sourceSchema.optional(),
});

balanceRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const household = await prisma.household.findUnique({ where: { id: req.auth.householdId } });
    if (!household) throw new AppError(404, 'HOUSEHOLD_NOT_FOUND', 'Casal não encontrado.');
    res.json({ data: serializeHousehold(household) });
  }),
);

balanceRouter.get(
  '/movements',
  asyncHandler(async (req, res) => {
    const query = listSchema.parse(req.query);
    const where: Prisma.BalanceMovementWhereInput = {
      householdId: req.auth.householdId,
      ...(query.source ? { source: query.source as MovementSource } : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.balanceMovement.findMany({
        where,
        include: { actor: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.balanceMovement.count({ where }),
    ]);
    res.json({ data: items.map(serializeMovement), meta: paginationMeta(query.page, query.limit, total) });
  }),
);

balanceRouter.post(
  '/adjustments',
  asyncHandler(async (req, res) => {
    const input = adjustmentSchema.parse(req.body);
    const sourceId = randomUUID();
    await prisma.$transaction(async (tx) => {
      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.MANUAL_ADJUSTMENT,
        sourceId,
        description: input.reason,
        delta: createBalanceDelta(input.lucasDelta, input.stefaniDelta, 1),
      });
    });
    const household = await prisma.household.findUniqueOrThrow({ where: { id: req.auth.householdId } });
    res.status(201).json({ data: serializeHousehold(household) });
  }),
);
