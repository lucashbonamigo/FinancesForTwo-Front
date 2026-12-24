import { Router } from 'express';
import { MovementSource, Partner, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { allocateBalance, applyBalanceMovement } from '../../services/balance.service.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeDebt, serializeDebtPayment } from '../../shared/serializers.js';
import {
  categorySchema,
  dateSchema,
  idParamsSchema,
  moneySchema,
  monthSchema,
  paginationMeta,
  paginationSchema,
  partnerSchema,
} from '../../shared/validation.js';

export const debtRouter = Router();

const createSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    totalAmount: moneySchema,
    totalInstallments: z.coerce.number().int().min(1).max(1200),
    paidInstallments: z.coerce.number().int().min(0).default(0),
    startMonth: monthSchema,
    category: categorySchema,
    responsible: partnerSchema,
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .refine((input) => input.paidInstallments <= input.totalInstallments, {
    path: ['paidInstallments'],
    message: 'A quantidade paga não pode exceder o total de parcelas.',
  });

const updateSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    totalAmount: moneySchema.optional(),
    totalInstallments: z.coerce.number().int().min(1).max(1200).optional(),
    startMonth: monthSchema.optional(),
    category: categorySchema.optional(),
    responsible: partnerSchema.optional(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Envie ao menos um campo.');

const paymentSchema = z.object({ paidAt: dateSchema.optional() }).strict();
const paymentParamsSchema = z.object({ id: z.uuid(), paymentId: z.uuid() });
const listSchema = paginationSchema.extend({
  startMonth: monthSchema.optional(),
  responsible: partnerSchema.optional(),
  search: z.string().trim().max(100).optional(),
});

function installmentAmount(totalAmount: number, totalInstallments: number): number {
  return Math.round((totalAmount / totalInstallments) * 100) / 100;
}

debtRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listSchema.parse(req.query);
    const where: Prisma.DebtPlanWhereInput = {
      householdId: req.auth.householdId,
      ...(query.startMonth ? { startMonth: query.startMonth } : {}),
      ...(query.responsible ? { responsible: query.responsible as Partner } : {}),
      ...(query.search ? { title: { contains: query.search } } : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.debtPlan.findMany({
        where,
        include: { payments: { orderBy: { installmentNumber: 'desc' } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.debtPlan.count({ where }),
    ]);
    res.json({ data: items.map(serializeDebt), meta: paginationMeta(query.page, query.limit, total) });
  }),
);

debtRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const debt = await prisma.debtPlan.findFirst({
      where: { id, householdId: req.auth.householdId },
      include: { payments: { orderBy: { installmentNumber: 'desc' } } },
    });
    if (!debt) throw new AppError(404, 'DEBT_NOT_FOUND', 'Dívida não encontrada.');
    res.json({ data: serializeDebt(debt) });
  }),
);

debtRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const debt = await prisma.debtPlan.create({
      data: {
        householdId: req.auth.householdId,
        title: input.title,
        totalAmount: input.totalAmount,
        totalInstallments: input.totalInstallments,
        installmentAmount: installmentAmount(input.totalAmount, input.totalInstallments),
        paidInstallments: input.paidInstallments,
        startMonth: input.startMonth,
        category: input.category,
        responsible: input.responsible as Partner,
        notes: input.notes || null,
      },
      include: { payments: true },
    });
    res.status(201).json({ data: serializeDebt(debt) });
  }),
);

debtRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateSchema.parse(req.body);
    const current = await prisma.debtPlan.findFirst({
      where: { id, householdId: req.auth.householdId },
      include: { _count: { select: { payments: true } } },
    });
    if (!current) throw new AppError(404, 'DEBT_NOT_FOUND', 'Dívida não encontrada.');

    const changesFinancialTerms =
      input.totalAmount !== undefined ||
      input.totalInstallments !== undefined ||
      input.responsible !== undefined;
    if (changesFinancialTerms && current._count.payments > 0) {
      throw new AppError(
        409,
        'DEBT_HAS_PAYMENTS',
        'Não é possível alterar valor, parcelas ou responsável depois de registrar pagamentos.',
      );
    }

    const nextTotal = input.totalAmount ?? Number(current.totalAmount);
    const nextInstallments = input.totalInstallments ?? current.totalInstallments;
    if (nextInstallments < current.paidInstallments) {
      throw new AppError(422, 'INSTALLMENTS_BELOW_PAID', 'O total de parcelas não pode ser menor que as parcelas pagas.');
    }

    const debt = await prisma.debtPlan.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.totalAmount !== undefined ? { totalAmount: input.totalAmount } : {}),
        ...(input.totalInstallments !== undefined ? { totalInstallments: input.totalInstallments } : {}),
        ...(input.totalAmount !== undefined || input.totalInstallments !== undefined
          ? { installmentAmount: installmentAmount(nextTotal, nextInstallments) }
          : {}),
        ...(input.startMonth !== undefined ? { startMonth: input.startMonth } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.responsible !== undefined ? { responsible: input.responsible as Partner } : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
      },
      include: { payments: { orderBy: { installmentNumber: 'desc' } } },
    });
    res.json({ data: serializeDebt(debt) });
  }),
);

debtRouter.post(
  '/:id/payments',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = paymentSchema.parse(req.body);

    const result = await prisma.$transaction(
      async (tx) => {
        const debt = await tx.debtPlan.findFirst({ where: { id, householdId: req.auth.householdId } });
        if (!debt) throw new AppError(404, 'DEBT_NOT_FOUND', 'Dívida não encontrada.');
        if (debt.paidInstallments >= debt.totalInstallments) {
          throw new AppError(409, 'DEBT_ALREADY_PAID', 'Todas as parcelas já foram pagas.');
        }

        const number = debt.paidInstallments + 1;
        const amount =
          number === debt.totalInstallments
            ? Math.round((Number(debt.totalAmount) - Number(debt.installmentAmount) * (number - 1)) * 100) / 100
            : Number(debt.installmentAmount);

        const changed = await tx.debtPlan.updateMany({
          where: { id, householdId: req.auth.householdId, paidInstallments: debt.paidInstallments },
          data: { paidInstallments: { increment: 1 } },
        });
        if (changed.count !== 1) throw new AppError(409, 'CONCURRENT_UPDATE', 'Outra parcela foi paga ao mesmo tempo.');

        const payment = await tx.debtPayment.create({
          data: {
            debtPlanId: debt.id,
            householdId: req.auth.householdId,
            installmentNumber: number,
            amount,
            paidAt: input.paidAt ?? new Date(),
          },
        });
        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.DEBT_PAYMENT,
          sourceId: payment.id,
          description: `Parcela ${number}/${debt.totalInstallments}: ${debt.title}`,
          delta: allocateBalance(payment.amount, debt.responsible, -1),
        });
        return { debt, payment };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    res.status(201).json({ data: serializeDebtPayment(result.payment) });
  }),
);

debtRouter.delete(
  '/:id/payments/:paymentId',
  asyncHandler(async (req, res) => {
    const { id, paymentId } = paymentParamsSchema.parse(req.params);
    await prisma.$transaction(
      async (tx) => {
        const debt = await tx.debtPlan.findFirst({ where: { id, householdId: req.auth.householdId } });
        if (!debt) throw new AppError(404, 'DEBT_NOT_FOUND', 'Dívida não encontrada.');
        const payment = await tx.debtPayment.findFirst({
          where: { id: paymentId, debtPlanId: id, householdId: req.auth.householdId },
        });
        if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
        if (payment.installmentNumber !== debt.paidInstallments) {
          throw new AppError(409, 'ONLY_LAST_PAYMENT_CAN_BE_REMOVED', 'Somente o pagamento mais recente pode ser desfeito.');
        }

        const changed = await tx.debtPlan.updateMany({
          where: { id, paidInstallments: debt.paidInstallments },
          data: { paidInstallments: { decrement: 1 } },
        });
        if (changed.count !== 1) throw new AppError(409, 'CONCURRENT_UPDATE', 'A dívida foi alterada ao mesmo tempo.');

        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.DEBT_PAYMENT,
          sourceId: payment.id,
          description: `Pagamento desfeito: ${debt.title}`,
          delta: allocateBalance(payment.amount, debt.responsible, 1),
        });
        await tx.debtPayment.delete({ where: { id: payment.id } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    res.status(204).send();
  }),
);

debtRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const deleted = await prisma.debtPlan.deleteMany({ where: { id, householdId: req.auth.householdId } });
    if (deleted.count !== 1) throw new AppError(404, 'DEBT_NOT_FOUND', 'Dívida não encontrada.');
    res.status(204).send();
  }),
);
