import { Router } from 'express';
import {
  DebitResponsible,
  type Goal,
  type GoalContribution,
  MovementSource,
  Partner,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import {
  allocateBalance,
  applyBalanceMovement,
  combineDeltas,
  createBalanceDelta,
} from '../../services/balance.service.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeContribution, serializeGoal } from '../../shared/serializers.js';
import {
  dateSchema,
  goalCategorySchema,
  idParamsSchema,
  moneySchema,
  monthSchema,
  nonNegativeMoneySchema,
  paginationMeta,
  paginationSchema,
  partnerSchema,
} from '../../shared/validation.js';

export const goalRouter = Router();

const debitConfigSchema = z
  .object({
    monthlyAmount: moneySchema,
    responsible: z.enum(['LUCAS', 'STEFANI', 'AMBOS']),
    lucasAmount: nonNegativeMoneySchema.optional(),
    stefaniAmount: nonNegativeMoneySchema.optional(),
    isAutomatic: z.boolean().default(false),
  })
  .strict()
  .superRefine((config, context) => {
    if (config.responsible === 'AMBOS') {
      const onlyOneAmount = (config.lucasAmount === undefined) !== (config.stefaniAmount === undefined);
      if (onlyOneAmount) {
        context.addIssue({ code: 'custom', path: ['lucasAmount'], message: 'Informe os dois valores da divisão.' });
      }
      if (
        config.lucasAmount !== undefined &&
        config.stefaniAmount !== undefined &&
        Math.abs(config.lucasAmount + config.stefaniAmount - config.monthlyAmount) > 0.001
      ) {
        context.addIssue({
          code: 'custom',
          path: ['monthlyAmount'],
          message: 'A soma de lucasAmount e stefaniAmount deve ser igual ao valor mensal.',
        });
      }
    } else if (config.lucasAmount !== undefined || config.stefaniAmount !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['responsible'],
        message: 'A divisão individual só pode ser informada quando o responsável é AMBOS.',
      });
    }
  });

const createSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    category: goalCategorySchema,
    targetAmount: moneySchema,
    targetDate: z.string().trim().min(1).max(50),
    debitConfig: debitConfigSchema.optional().nullable(),
    initialContribution: nonNegativeMoneySchema.default(0),
    contributor: partnerSchema.default('CONJUNTO'),
    contributionDate: dateSchema.optional(),
  })
  .strict()
  .refine((input) => input.initialContribution <= input.targetAmount, {
    path: ['initialContribution'],
    message: 'O aporte inicial não pode exceder a meta.',
  });

const updateSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    category: goalCategorySchema.optional(),
    targetAmount: moneySchema.optional(),
    targetDate: z.string().trim().min(1).max(50).optional(),
    debitConfig: debitConfigSchema.optional().nullable(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Envie ao menos um campo.');

const contributionSchema = z
  .object({
    amount: moneySchema,
    contributor: partnerSchema,
    date: dateSchema.optional(),
  })
  .strict();

const contributionParamsSchema = z.object({
  id: z.uuid(),
  contributionId: z.uuid(),
});

const listSchema = paginationSchema.extend({
  category: goalCategorySchema.optional(),
  search: z.string().trim().max(100).optional(),
});

const automaticSchema = z
  .object({
    month: monthSchema,
    date: dateSchema.optional(),
  })
  .strict();

function normalizedDebitConfig(config: z.output<typeof debitConfigSchema> | null | undefined) {
  if (!config) {
    return {
      monthlyAmount: null,
      debitResponsible: null,
      lucasAmount: null,
      stefaniAmount: null,
      isAutomatic: false,
    };
  }

  let lucasAmount: number | null = null;
  let stefaniAmount: number | null = null;
  if (config.responsible === 'AMBOS') {
    if (config.lucasAmount !== undefined && config.stefaniAmount !== undefined) {
      lucasAmount = config.lucasAmount;
      stefaniAmount = config.stefaniAmount;
    } else {
      const totalCents = Math.round(config.monthlyAmount * 100);
      const stefaniCents = Math.floor(totalCents / 2);
      lucasAmount = (totalCents - stefaniCents) / 100;
      stefaniAmount = stefaniCents / 100;
    }
  }

  return {
    monthlyAmount: config.monthlyAmount,
    debitResponsible: config.responsible as DebitResponsible,
    lucasAmount,
    stefaniAmount,
    isAutomatic: config.isAutomatic,
  };
}

function contributionDebit(contribution: GoalContribution, direction: 1 | -1) {
  if (contribution.lucasAmount !== null && contribution.stefaniAmount !== null) {
    return createBalanceDelta(contribution.lucasAmount, contribution.stefaniAmount, direction);
  }
  return allocateBalance(contribution.amount, contribution.contributor, direction);
}

function automaticParts(goal: Goal): {
  amount: number;
  contributor: Partner;
  lucasAmount: number;
  stefaniAmount: number;
} | null {
  if (!goal.monthlyAmount || !goal.debitResponsible) return null;
  const remainingCents = Math.max(0, Math.round((Number(goal.targetAmount) - Number(goal.currentAmount)) * 100));
  const monthlyCents = Math.round(Number(goal.monthlyAmount) * 100);
  const amountCents = Math.min(remainingCents, monthlyCents);
  if (amountCents <= 0) return null;

  if (goal.debitResponsible === DebitResponsible.LUCAS) {
    return { amount: amountCents / 100, contributor: Partner.LUCAS, lucasAmount: amountCents / 100, stefaniAmount: 0 };
  }
  if (goal.debitResponsible === DebitResponsible.STEFANI) {
    return { amount: amountCents / 100, contributor: Partner.STEFANI, lucasAmount: 0, stefaniAmount: amountCents / 100 };
  }

  const configuredLucas = Number(goal.lucasAmount ?? Number(goal.monthlyAmount) / 2);
  const configuredTotal = Number(goal.monthlyAmount);
  const lucasCents = Math.min(amountCents, Math.round(amountCents * (configuredLucas / configuredTotal)));
  return {
    amount: amountCents / 100,
    contributor: Partner.CONJUNTO,
    lucasAmount: lucasCents / 100,
    stefaniAmount: (amountCents - lucasCents) / 100,
  };
}

goalRouter.post(
  '/process-automatic',
  asyncHandler(async (req, res) => {
    const input = automaticSchema.parse(req.body);
    const contributionDate = input.date ?? new Date(`${input.month}-01T00:00:00.000Z`);

    const result = await prisma.$transaction(
      async (tx) => {
        const goals = await tx.goal.findMany({
          where: {
            householdId: req.auth.householdId,
            isAutomatic: true,
            monthlyAmount: { not: null },
          },
          orderBy: { createdAt: 'asc' },
        });

        const created: GoalContribution[] = [];
        let skipped = 0;
        for (const goal of goals) {
          const existing = await tx.goalContribution.findUnique({
            where: { goalId_referenceMonth: { goalId: goal.id, referenceMonth: input.month } },
          });
          const parts = automaticParts(goal);
          if (existing || !parts) {
            skipped += 1;
            continue;
          }

          const contribution = await tx.goalContribution.create({
            data: {
              goalId: goal.id,
              householdId: req.auth.householdId,
              contributor: parts.contributor,
              amount: parts.amount,
              lucasAmount: parts.lucasAmount,
              stefaniAmount: parts.stefaniAmount,
              date: contributionDate,
              isAutomatic: true,
              referenceMonth: input.month,
            },
          });
          await tx.goal.update({
            where: { id: goal.id },
            data: { currentAmount: { increment: parts.amount } },
          });
          await applyBalanceMovement(tx, {
            householdId: req.auth.householdId,
            actorId: req.auth.userId,
            source: MovementSource.GOAL_CONTRIBUTION,
            sourceId: contribution.id,
            description: `Aporte automático em ${goal.title} (${input.month})`,
            delta: createBalanceDelta(parts.lucasAmount, parts.stefaniAmount, -1),
          });
          created.push(contribution);
        }
        return { created, skipped };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    res.json({
      data: {
        processed: result.created.length,
        skipped: result.skipped,
        contributions: result.created.map(serializeContribution),
      },
    });
  }),
);

goalRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listSchema.parse(req.query);
    const where: Prisma.GoalWhereInput = {
      householdId: req.auth.householdId,
      ...(query.category ? { category: query.category } : {}),
      ...(query.search ? { title: { contains: query.search } } : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.goal.findMany({
        where,
        include: { contributions: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.goal.count({ where }),
    ]);
    res.json({ data: items.map(serializeGoal), meta: paginationMeta(query.page, query.limit, total) });
  }),
);

goalRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const goal = await prisma.goal.findFirst({
      where: { id, householdId: req.auth.householdId },
      include: { contributions: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] } },
    });
    if (!goal) throw new AppError(404, 'GOAL_NOT_FOUND', 'Meta não encontrada.');
    res.json({ data: serializeGoal(goal) });
  }),
);

goalRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const goal = await prisma.$transaction(async (tx) => {
      const created = await tx.goal.create({
        data: {
          householdId: req.auth.householdId,
          title: input.title,
          category: input.category,
          targetAmount: input.targetAmount,
          currentAmount: input.initialContribution,
          targetDate: input.targetDate,
          ...normalizedDebitConfig(input.debitConfig),
        },
      });

      if (input.initialContribution > 0) {
        const contribution = await tx.goalContribution.create({
          data: {
            goalId: created.id,
            householdId: req.auth.householdId,
            contributor: input.contributor as Partner,
            amount: input.initialContribution,
            date: input.contributionDate ?? new Date(),
          },
        });
        await applyBalanceMovement(tx, {
          householdId: req.auth.householdId,
          actorId: req.auth.userId,
          source: MovementSource.GOAL_CONTRIBUTION,
          sourceId: contribution.id,
          description: `Aporte inicial em ${created.title}`,
          delta: allocateBalance(contribution.amount, contribution.contributor, -1),
        });
      }

      return tx.goal.findUniqueOrThrow({
        where: { id: created.id },
        include: { contributions: { orderBy: { createdAt: 'desc' } } },
      });
    });
    res.status(201).json({ data: serializeGoal(goal) });
  }),
);

goalRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = updateSchema.parse(req.body);
    const current = await prisma.goal.findFirst({ where: { id, householdId: req.auth.householdId } });
    if (!current) throw new AppError(404, 'GOAL_NOT_FOUND', 'Meta não encontrada.');
    if (input.targetAmount !== undefined && input.targetAmount < Number(current.currentAmount)) {
      throw new AppError(422, 'TARGET_BELOW_CURRENT', 'O valor-alvo não pode ser menor que o valor já acumulado.');
    }

    const goal = await prisma.goal.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.targetAmount !== undefined ? { targetAmount: input.targetAmount } : {}),
        ...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
        ...(input.debitConfig !== undefined ? normalizedDebitConfig(input.debitConfig) : {}),
      },
      include: { contributions: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] } },
    });
    res.json({ data: serializeGoal(goal) });
  }),
);

goalRouter.post(
  '/:id/contributions',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const input = contributionSchema.parse(req.body);
    const contribution = await prisma.$transaction(async (tx) => {
      const goal = await tx.goal.findFirst({ where: { id, householdId: req.auth.householdId } });
      if (!goal) throw new AppError(404, 'GOAL_NOT_FOUND', 'Meta não encontrada.');
      if (Number(goal.currentAmount) + input.amount > Number(goal.targetAmount)) {
        throw new AppError(422, 'CONTRIBUTION_EXCEEDS_TARGET', 'O aporte ultrapassa o valor-alvo da meta.');
      }

      const created = await tx.goalContribution.create({
        data: {
          goalId: goal.id,
          householdId: req.auth.householdId,
          contributor: input.contributor as Partner,
          amount: input.amount,
          date: input.date ?? new Date(),
        },
      });
      await tx.goal.update({ where: { id: goal.id }, data: { currentAmount: { increment: input.amount } } });
      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.GOAL_CONTRIBUTION,
        sourceId: created.id,
        description: `Aporte em ${goal.title}`,
        delta: allocateBalance(created.amount, created.contributor, -1),
      });
      return created;
    });
    res.status(201).json({ data: serializeContribution(contribution) });
  }),
);

goalRouter.delete(
  '/:id/contributions/:contributionId',
  asyncHandler(async (req, res) => {
    const { id, contributionId } = contributionParamsSchema.parse(req.params);
    await prisma.$transaction(async (tx) => {
      const contribution = await tx.goalContribution.findFirst({
        where: { id: contributionId, goalId: id, householdId: req.auth.householdId },
        include: { goal: true },
      });
      if (!contribution) throw new AppError(404, 'CONTRIBUTION_NOT_FOUND', 'Aporte não encontrado.');

      await tx.goal.update({
        where: { id },
        data: { currentAmount: { decrement: contribution.amount } },
      });
      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.GOAL_CONTRIBUTION,
        sourceId: contribution.id,
        description: `Exclusão de aporte em ${contribution.goal.title}`,
        delta: contributionDebit(contribution, 1),
      });
      await tx.goalContribution.delete({ where: { id: contribution.id } });
    });
    res.status(204).send();
  }),
);

goalRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    await prisma.$transaction(async (tx) => {
      const goal = await tx.goal.findFirst({
        where: { id, householdId: req.auth.householdId },
        include: { contributions: true },
      });
      if (!goal) throw new AppError(404, 'GOAL_NOT_FOUND', 'Meta não encontrada.');

      const refund = combineDeltas(...goal.contributions.map((item) => contributionDebit(item, 1)));
      await applyBalanceMovement(tx, {
        householdId: req.auth.householdId,
        actorId: req.auth.userId,
        source: MovementSource.GOAL_CONTRIBUTION,
        sourceId: goal.id,
        description: `Exclusão da meta e devolução dos aportes: ${goal.title}`,
        delta: refund,
      });
      await tx.goal.delete({ where: { id } });
    });
    res.status(204).send();
  }),
);
