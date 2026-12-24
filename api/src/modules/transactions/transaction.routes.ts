import { Router } from 'express';
import { MovementSource, Partner, Prisma, TransactionType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { allocateBalance, applyBalanceMovement, combineDeltas, reverseDelta } from '../../services/balance.service.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeTransaction } from '../../shared/serializers.js';
import {
  categorySchema,
  dateSchema,
  idParamsSchema,
  moneySchema,
  monthFromDate,
  monthSchema,
  paginationMeta,
  paginationSchema,
  partnerSchema,
} from '../../shared/validation.js';

export const transactionRouter = Router();
const transactionTypeSchema = z.enum(['EXPENSE', 'INCOME']);

const createSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    amount: moneySchema,
    category: categorySchema,
    type: transactionTypeSchema,
    paidBy: partnerSchema,
    date: dateSchema,
    month: monthSchema.optional(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict();

const updateSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    amount: moneySchema.optional(),
    category: categorySchema.optional(),
    type: transactionTypeSchema.optional(),
    paidBy: partnerSchema.optional(),
    date: dateSchema.optional(),
    month: monthSchema.optional(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Envie ao menos um campo.');

const listSchema = paginationSchema.extend({
  month: monthSchema.optional(),
  category: categorySchema.optional(),
  type: transactionTypeSchema.optional(),
  paidBy: partnerSchema.optional(),
  search: z.string().trim().max(100).optional(),
});

function transactionDelta(amount: Prisma.Decimal | number, paidBy: Partner, type: TransactionType) {
  return allocateBalance(amount, paidBy, type === TransactionType.INCOME ? 1 : -1);
}

transactionRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listSchema.parse(req.query);
    const where: Prisma.FinancialTransactionWhereInput = {
      householdId: req.auth.householdId,
      ...(query.month ? { month: query.month } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.type ? { type: query.type as TransactionType } : {}),
      ...(query.paidBy ? { paidBy: query.paidBy as Partner } : {}),
      ...(query.search
        ? { OR: [{ title: { contains: query.search } }, { notes: { contains: query.search } }] }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.financialTransaction.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.financialTransaction.count({ where }),
    ]);
    res.json({ data: items.map(serializeTransaction), meta: paginationMeta(query.page, query.limit, total) });
  }),
);

transactionRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const item = await prisma.financialTransaction.findFirst({
      where: { id, householdId: req.auth.householdId },
    });
    if (!item) throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Lançamento não encontrado.');
    res.json({ data: serializeTransaction(item) });
  }),
);

transactionRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.financialTransaction.create({
        data: {
          householdId: req.auth.householdId,
          title: input.title,
          amount: input.amount,
          category: input.category,
          type: input.type as TransactionType,
          paidBy: input.paidBy as Partner,
          date: input.date,
          month: input.month ?? monthFromDate(input.date),
          notes: input.notes || null,
        },
      });
      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.TRANSACTION,
        sourceId: created.id,
        description: `${created.type === TransactionType.INCOME ? 'Receita' : 'Despesa'}: ${created.title}`,
        delta: transactionDelta(created.amount, created.paidBy, created.type),
      });
      return created;
    });
    res.status(201).json({ data: serializeTransaction(item) });
  }),
);

transactionRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateSchema.parse(req.body);
    const item = await prisma.$transaction(
      async (tx) => {
        const current = await tx.financialTransaction.findFirst({
          where: { id, householdId: req.auth.householdId },
        });
        if (!current) throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Lançamento não encontrado.');

        const nextAmount = input.amount ?? Number(current.amount);
        const nextPaidBy = (input.paidBy ?? current.paidBy) as Partner;
        const nextType = (input.type ?? current.type) as TransactionType;
        const nextDate = input.date ?? current.date;

        const updated = await tx.financialTransaction.update({
          where: { id },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.amount !== undefined ? { amount: input.amount } : {}),
            ...(input.category !== undefined ? { category: input.category } : {}),
            ...(input.type !== undefined ? { type: input.type as TransactionType } : {}),
            ...(input.paidBy !== undefined ? { paidBy: input.paidBy as Partner } : {}),
            ...(input.date !== undefined ? { date: input.date } : {}),
            ...(input.month !== undefined || input.date !== undefined
              ? { month: input.month ?? monthFromDate(nextDate) }
              : {}),
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
          },
        });

        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.TRANSACTION,
          sourceId: current.id,
          description: `Ajuste do lançamento: ${updated.title}`,
          delta: combineDeltas(
            reverseDelta(transactionDelta(current.amount, current.paidBy, current.type)),
            transactionDelta(nextAmount, nextPaidBy, nextType),
          ),
        });
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    res.json({ data: serializeTransaction(item) });
  }),
);

transactionRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await prisma.$transaction(async (tx) => {
      const item = await tx.financialTransaction.findFirst({
        where: { id, householdId: req.auth.householdId },
      });
      if (!item) throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Lançamento não encontrado.');

      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.TRANSACTION,
        sourceId: item.id,
        description: `Exclusão do lançamento: ${item.title}`,
        delta: reverseDelta(transactionDelta(item.amount, item.paidBy, item.type)),
      });
      await tx.financialTransaction.delete({ where: { id } });
    });
    res.status(204).send();
  }),
);
