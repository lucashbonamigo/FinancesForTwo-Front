import { Router } from 'express';
import { MovementSource, Partner, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { allocateBalance, applyBalanceMovement, combineDeltas, reverseDelta } from '../../services/balance.service.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeBill } from '../../shared/serializers.js';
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

export const billRouter = Router();

const createSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    category: categorySchema,
    amount: moneySchema,
    dueDate: dateSchema,
    month: monthSchema.optional(),
    responsible: partnerSchema,
    isPaid: z.boolean().default(false),
    paidAt: dateSchema.optional(),
  })
  .strict()
  .refine((input) => !input.paidAt || input.isPaid, {
    path: ['paidAt'],
    message: 'paidAt só pode ser informado para uma conta paga.',
  });

const updateSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    category: categorySchema.optional(),
    amount: moneySchema.optional(),
    dueDate: dateSchema.optional(),
    month: monthSchema.optional(),
    responsible: partnerSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Envie ao menos um campo.');

const statusSchema = z
  .object({
    isPaid: z.boolean(),
    paidAt: dateSchema.optional(),
  })
  .strict();

const listSchema = paginationSchema.extend({
  month: monthSchema.optional(),
  responsible: partnerSchema.optional(),
  isPaid: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  search: z.string().trim().max(100).optional(),
});

billRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listSchema.parse(req.query);
    const where: Prisma.BillWhereInput = {
      householdId: req.auth.householdId,
      ...(query.month ? { month: query.month } : {}),
      ...(query.responsible ? { responsible: query.responsible as Partner } : {}),
      ...(query.isPaid === undefined ? {} : { isPaid: query.isPaid }),
      ...(query.search ? { title: { contains: query.search } } : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.bill.findMany({
        where,
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.bill.count({ where }),
    ]);
    res.json({ data: items.map(serializeBill), meta: paginationMeta(query.page, query.limit, total) });
  }),
);

billRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const bill = await prisma.bill.findFirst({ where: { id, householdId: req.auth.householdId } });
    if (!bill) throw new AppError(404, 'BILL_NOT_FOUND', 'Conta não encontrada.');
    res.json({ data: serializeBill(bill) });
  }),
);

billRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const bill = await prisma.$transaction(async (tx) => {
      const created = await tx.bill.create({
        data: {
          householdId: req.auth.householdId,
          title: input.title,
          category: input.category,
          amount: input.amount,
          dueDate: input.dueDate,
          month: input.month ?? monthFromDate(input.dueDate),
          responsible: input.responsible as Partner,
          isPaid: input.isPaid,
          paidAt: input.isPaid ? (input.paidAt ?? new Date()) : null,
        },
      });
      if (created.isPaid) {
        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.BILL,
          sourceId: created.id,
          description: `Conta paga: ${created.title}`,
          delta: allocateBalance(created.amount, created.responsible, -1),
        });
      }
      return created;
    });
    res.status(201).json({ data: serializeBill(bill) });
  }),
);

billRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateSchema.parse(req.body);
    const bill = await prisma.$transaction(
      async (tx) => {
        const current = await tx.bill.findFirst({ where: { id, householdId: req.auth.householdId } });
        if (!current) throw new AppError(404, 'BILL_NOT_FOUND', 'Conta não encontrada.');

        const nextAmount = input.amount ?? Number(current.amount);
        const nextResponsible = (input.responsible ?? current.responsible) as Partner;
        const nextDate = input.dueDate ?? current.dueDate;
        const updated = await tx.bill.update({
          where: { id },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.category !== undefined ? { category: input.category } : {}),
            ...(input.amount !== undefined ? { amount: input.amount } : {}),
            ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
            ...(input.month !== undefined || input.dueDate !== undefined
              ? { month: input.month ?? monthFromDate(nextDate) }
              : {}),
            ...(input.responsible !== undefined ? { responsible: input.responsible as Partner } : {}),
          },
        });

        if (current.isPaid) {
          await applyBalanceMovement(tx, {
            householdId: req.auth.householdId,
            actorId: req.auth.userId,
            source: MovementSource.BILL,
            sourceId: current.id,
            description: `Ajuste da conta paga: ${updated.title}`,
            delta: combineDeltas(
              reverseDelta(allocateBalance(current.amount, current.responsible, -1)),
              allocateBalance(nextAmount, nextResponsible, -1),
            ),
          });
        }
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    res.json({ data: serializeBill(bill) });
  }),
);

billRouter.patch(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = statusSchema.parse(req.body);
    const bill = await prisma.$transaction(async (tx) => {
      const current = await tx.bill.findFirst({ where: { id, householdId: req.auth.householdId } });
      if (!current) throw new AppError(404, 'BILL_NOT_FOUND', 'Conta não encontrada.');
      if (current.isPaid === input.isPaid) return current;

      const changed = await tx.bill.updateMany({
        where: { id, householdId: req.auth.householdId, isPaid: current.isPaid },
        data: { isPaid: input.isPaid, paidAt: input.isPaid ? (input.paidAt ?? new Date()) : null },
      });
      if (changed.count !== 1) throw new AppError(409, 'CONCURRENT_UPDATE', 'A conta foi alterada ao mesmo tempo.');

      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.BILL,
        sourceId: current.id,
        description: `${input.isPaid ? 'Conta paga' : 'Pagamento desfeito'}: ${current.title}`,
        delta: allocateBalance(current.amount, current.responsible, input.isPaid ? -1 : 1),
      });

      return tx.bill.findUniqueOrThrow({ where: { id } });
    });
    res.json({ data: serializeBill(bill) });
  }),
);

billRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await prisma.$transaction(async (tx) => {
      const bill = await tx.bill.findFirst({ where: { id, householdId: req.auth.householdId } });
      if (!bill) throw new AppError(404, 'BILL_NOT_FOUND', 'Conta não encontrada.');
      if (bill.isPaid) {
        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.BILL,
          sourceId: bill.id,
          description: `Exclusão da conta paga: ${bill.title}`,
          delta: allocateBalance(bill.amount, bill.responsible, 1),
        });
      }
      await tx.bill.delete({ where: { id } });
    });
    res.status(204).send();
  }),
);
