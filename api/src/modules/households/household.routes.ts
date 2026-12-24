import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { hashToken } from '../../lib/jwt.js';
import { prisma } from '../../lib/prisma.js';
import { requireOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeHousehold, serializeUser } from '../../shared/serializers.js';
import { monthSchema } from '../../shared/validation.js';

export const householdRouter = Router();

const updateHouseholdSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    partner1Name: z.string().trim().min(1).max(80).optional(),
    partner1AvatarColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    partner2Name: z.string().trim().min(1).max(80).optional(),
    partner2AvatarColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    monthReference: monthSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Envie ao menos um campo.');

const invitationSchema = z
  .object({
    email: z.email('E-mail inválido.').max(191).transform((value) => value.trim().toLowerCase()).optional(),
  })
  .strict();

householdRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const household = await prisma.household.findUnique({ where: { id: req.auth.householdId } });
    if (!household) {
      throw new AppError(404, 'HOUSEHOLD_NOT_FOUND', 'Casal não encontrado.');
    }
    res.json({ data: serializeHousehold(household) });
  }),
);

householdRouter.patch(
  '/',
  asyncHandler(async (req, res) => {
    const input = updateHouseholdSchema.parse(req.body);
    const household = await prisma.household.update({
      where: { id: req.auth.householdId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.partner1Name !== undefined ? { partner1Name: input.partner1Name } : {}),
        ...(input.partner1AvatarColor !== undefined
          ? { partner1AvatarColor: input.partner1AvatarColor }
          : {}),
        ...(input.partner2Name !== undefined ? { partner2Name: input.partner2Name } : {}),
        ...(input.partner2AvatarColor !== undefined
          ? { partner2AvatarColor: input.partner2AvatarColor }
          : {}),
        ...(input.monthReference !== undefined ? { monthReference: input.monthReference } : {}),
      },
    });
    res.json({ data: serializeHousehold(household) });
  }),
);

householdRouter.get(
  '/members',
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      where: { householdId: req.auth.householdId },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ data: users.map(serializeUser) });
  }),
);

householdRouter.post(
  '/invitations',
  requireOwner,
  asyncHandler(async (req, res) => {
    const input = invitationSchema.parse(req.body);
    const memberCount = await prisma.user.count({ where: { householdId: req.auth.householdId } });
    if (memberCount >= 2) {
      throw new AppError(409, 'HOUSEHOLD_FULL', 'Este casal já possui dois usuários.');
    }

    const rawToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + env.INVITE_TTL_HOURS * 60 * 60 * 1000);
    const invitation = await prisma.invitation.create({
      data: {
        householdId: req.auth.householdId,
        createdById: req.auth.userId,
        email: input.email ?? null,
        tokenHash: hashToken(rawToken),
        expiresAt,
      },
    });

    res.status(201).json({
      data: {
        id: invitation.id,
        token: rawToken,
        email: invitation.email,
        expiresAt: invitation.expiresAt.toISOString(),
      },
    });
  }),
);
