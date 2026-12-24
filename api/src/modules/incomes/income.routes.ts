import { Router } from 'express';
import { MovementSource, Partner, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { allocateBalance, applyBalanceMovement, combineDeltas, reverseDelta } from '../../services/balance.service.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeIncome } from '../../shared/serializers.js';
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

export const incomeRouter = Router();

const createIncomeSchema = z
  .object({
    description: z.string().trim().min(2).max(180),
    amount: moneySchema,
    date: dateSchema,
    month: monthSchema.optional(),
    recipient: partnerSchema,
    category: categorySchema.optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
    isReceived: z.boolean().default(false),
  })
  .strict();

const updateIncomeSchema = z
  .object({
    description: z.string().trim().min(2).max(180).optional(),
    amount: moneySchema.optional(),
    date: dateSchema.optional(),
    month: monthSchema.optional(),
    recipient: partnerSchema.optional(),
    category: categorySchema.optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
    isReceived: z.boolean().optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Envie ao menos um campo.');

const statusSchema = z.object({ isReceived: z.boolean() }).strict();

const listIncomeSchema = paginationSchema.extend({
  month: monthSchema.optional(),
  recipient: partnerSchema.optional(),
  isReceived: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  search: z.string().trim().max(100).optional(),
});

incomeRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listIncomeSchema.parse(req.query);
    const where: Prisma.IncomeWhereInput = {
      householdId: req.auth.householdId,
      ...(query.month ? { month: query.month } : {}),
      ...(query.recipient ? { recipient: query.recipient } : {}),
      ...(query.isReceived === undefined ? {} : { isReceived: query.isReceived }),
      ...(query.search
        ? {
            OR: [
              { description: { contains: query.search } },
              { category: { contains: query.search } },
              { notes: { contains: query.search } },
            ],
          }
        : {}),
    };

    const [items, total] = await prisma.$transaction([
      prisma.income.findMany({
        where,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.income.count({ where }),
    ]);

    res.json({ data: items.map(serializeIncome), meta: paginationMeta(query.page, query.limit, total) });
  }),
);

incomeRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const income = await prisma.income.findFirst({ where: { id, householdId: req.auth.householdId } });
    if (!income) throw new AppError(404, 'INCOME_NOT_FOUND', 'Entrada não encontrada.');
    res.json({ data: serializeIncome(income) });
  }),
);

incomeRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createIncomeSchema.parse(req.body);
    const income = await prisma.$transaction(async (tx) => {
      const created = await tx.income.create({
        data: {
          householdId: req.auth.householdId,
          description: input.description,
          amount: input.amount,
          date: input.date,
          month: input.month ?? monthFromDate(input.date),
          recipient: input.recipient as Partner,
          category: input.category ?? null,
          notes: input.notes || null,
          isReceived: input.isReceived,
        },
      });

      if (created.isReceived) {
        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.INCOME,
          sourceId: created.id,
          description: `Entrada recebida: ${created.description}`,
          delta: allocateBalance(created.amount, created.recipient, 1),
        });
      }
      return created;
    });

    res.status(201).json({ data: serializeIncome(income) });
  }),
);

incomeRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateIncomeSchema.parse(req.body);

    const income = await prisma.$transaction(
      async (tx) => {
        const current = await tx.income.findFirst({ where: { id, householdId: req.auth.householdId } });
        if (!current) throw new AppError(404, 'INCOME_NOT_FOUND', 'Entrada não encontrada.');

        const nextAmount = input.amount ?? Number(current.amount);
        const nextRecipient = (input.recipient ?? current.recipient) as Partner;
        const nextReceived = input.isReceived ?? current.isReceived;
        const nextDate = input.date ?? current.date;

        const oldDelta = current.isReceived
          ? reverseDelta(allocateBalance(current.amount, current.recipient, 1))
          : allocateBalance(0, Partner.LUCAS, 1);
        const newDelta = nextReceived
          ? allocateBalance(nextAmount, nextRecipient, 1)
          : allocateBalance(0, Partner.LUCAS, 1);

        const updated = await tx.income.update({
          where: { id },
          data: {
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.amount !== undefined ? { amount: input.amount } : {}),
            ...(input.date !== undefined ? { date: input.date } : {}),
            ...(input.month !== undefined || input.date !== undefined
              ? { month: input.month ?? monthFromDate(nextDate) }
              : {}),
            ...(input.recipient !== undefined ? { recipient: input.recipient as Partner } : {}),
            ...(input.category !== undefined ? { category: input.category } : {}),
            ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
            ...(input.isReceived !== undefined ? { isReceived: input.isReceived } : {}),
          },
        });

        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.INCOME,
          sourceId: current.id,
          description: `Ajuste da entrada: ${updated.description}`,
          delta: combineDeltas(oldDelta, newDelta),
        });
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    res.json({ data: serializeIncome(income) });
  }),
);

incomeRouter.patch(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const { isReceived } = statusSchema.parse(req.body);

    const income = await prisma.$transaction(async (tx) => {
      const current = await tx.income.findFirst({ where: { id, householdId: req.auth.householdId } });
      if (!current) throw new AppError(404, 'INCOME_NOT_FOUND', 'Entrada não encontrada.');
      if (current.isReceived === isReceived) return current;

      const changed = await tx.income.updateMany({
        where: { id, householdId: req.auth.householdId, isReceived: current.isReceived },
        data: { isReceived },
      });
      if (changed.count !== 1) {
        throw new AppError(409, 'CONCURRENT_UPDATE', 'A entrada foi alterada ao mesmo tempo.');
      }

      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.INCOME,
        sourceId: current.id,
        description: `${isReceived ? 'Entrada recebida' : 'Recebimento desfeito'}: ${current.description}`,
        delta: allocateBalance(current.amount, current.recipient, isReceived ? 1 : -1),
      });

      return { ...current, isReceived, updatedAt: new Date() };
    });

    res.json({ data: serializeIncome(income) });
  }),
);

incomeRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await prisma.$transaction(async (tx) => {
      const income = await tx.income.findFirst({ where: { id, householdId: req.auth.householdId } });
      if (!income) throw new AppError(404, 'INCOME_NOT_FOUND', 'Entrada não encontrada.');

      if (income.isReceived) {
        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.INCOME,
          sourceId: income.id,
          description: `Exclusão da entrada: ${income.description}`,
          delta: allocateBalance(income.amount, income.recipient, -1),
        });
      }
      await tx.income.delete({ where: { id } });
    });
    res.status(204).send();
  }),
);
