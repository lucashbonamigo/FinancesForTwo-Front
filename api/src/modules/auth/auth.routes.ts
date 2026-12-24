import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { Prisma, UserRole } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { hashToken, signAccessToken, signRefreshToken, verifyRefreshToken } from '../../lib/jwt.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import { serializeHousehold, serializeUser } from '../../shared/serializers.js';
import { nonNegativeMoneySchema, passwordSchema } from '../../shared/validation.js';

export const authRouter = Router();
const refreshCookieName = 'finances_refresh';

const emailSchema = z.email('E-mail inválido.').max(191).transform((value) => value.trim().toLowerCase());

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    password: passwordSchema,
    householdName: z.string().trim().min(2).max(120).default('Finanças a Dois'),
    partner1Name: z.string().trim().min(1).max(80).default('Lucas'),
    partner2Name: z.string().trim().min(1).max(80).default('Stefani'),
    partner1OpeningBalance: nonNegativeMoneySchema.default(0),
    partner2OpeningBalance: nonNegativeMoneySchema.default(0),
  })
  .strict();

const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
  })
  .strict();

const acceptInviteSchema = z
  .object({
    token: z.string().min(32).max(256),
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(refreshCookieName, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS * 1000,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(refreshCookieName, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/v1/auth',
  });
}

async function createSession(user: { id: string; householdId: string; role: UserRole }) {
  const [accessToken, refresh] = await Promise.all([
    signAccessToken({ userId: user.id, householdId: user.householdId, role: user.role }),
    signRefreshToken(user.id),
  ]);

  await prisma.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refresh.token),
      expiresAt: refresh.expiresAt,
    },
  });

  return { accessToken, refreshToken: refresh.token };
}

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) {
      throw new AppError(409, 'EMAIL_ALREADY_USED', 'Este e-mail já está cadastrado.');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const now = new Date();
    const monthReference = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    const result = await prisma.$transaction(async (tx) => {
      const household = await tx.household.create({
        data: {
          name: input.householdName,
          partner1Name: input.partner1Name,
          partner2Name: input.partner2Name,
          partner1Balance: input.partner1OpeningBalance,
          partner2Balance: input.partner2OpeningBalance,
          monthReference,
        },
      });

      const user = await tx.user.create({
        data: {
          householdId: household.id,
          name: input.name,
          email: input.email,
          passwordHash,
          role: UserRole.OWNER,
        },
      });

      if (input.partner1OpeningBalance > 0 || input.partner2OpeningBalance > 0) {
        await tx.balanceMovement.create({
          data: {
            householdId: household.id,
            actorId: user.id,
            source: 'OPENING_BALANCE',
            sourceId: household.id,
            description: 'Saldos iniciais do casal',
            lucasDelta: input.partner1OpeningBalance,
            stefaniDelta: input.partner2OpeningBalance,
          },
        });
      }

      return { user, household };
    });

    const session = await createSession(result.user);
    setRefreshCookie(res, session.refreshToken);
    res.status(201).json({
      data: {
        user: serializeUser(result.user),
        household: serializeHousehold(result.household),
        accessToken: session.accessToken,
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      },
    });
  }),
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    const passwordMatches = user ? await bcrypt.compare(input.password, user.passwordHash) : false;

    if (!user || !passwordMatches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.');
    }

    const session = await createSession(user);
    setRefreshCookie(res, session.refreshToken);
    res.json({
      data: {
        user: serializeUser(user),
        accessToken: session.accessToken,
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      },
    });
  }),
);

authRouter.post(
  '/accept-invite',
  asyncHandler(async (req, res) => {
    const input = acceptInviteSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const inviteHash = hashToken(input.token);

    const user = await prisma.$transaction(
      async (tx) => {
        const invitation = await tx.invitation.findUnique({ where: { tokenHash: inviteHash } });
        if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date()) {
          throw new AppError(400, 'INVALID_INVITATION', 'Convite inválido, utilizado ou expirado.');
        }
        if (invitation.email && invitation.email.toLowerCase() !== input.email) {
          throw new AppError(403, 'INVITATION_EMAIL_MISMATCH', 'O convite foi emitido para outro e-mail.');
        }

        const [members, existingUser] = await Promise.all([
          tx.user.count({ where: { householdId: invitation.householdId } }),
          tx.user.findUnique({ where: { email: input.email }, select: { id: true } }),
        ]);
        if (members >= 2) {
          throw new AppError(409, 'HOUSEHOLD_FULL', 'Este casal já possui dois usuários.');
        }
        if (existingUser) {
          throw new AppError(409, 'EMAIL_ALREADY_USED', 'Este e-mail já está cadastrado.');
        }

        const accepted = await tx.invitation.updateMany({
          where: { id: invitation.id, acceptedAt: null },
          data: { acceptedAt: new Date() },
        });
        if (accepted.count !== 1) {
          throw new AppError(409, 'INVITATION_ALREADY_USED', 'Este convite já foi utilizado.');
        }

        return tx.user.create({
          data: {
            householdId: invitation.householdId,
            name: input.name,
            email: input.email,
            passwordHash,
            role: UserRole.MEMBER,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const session = await createSession(user);
    setRefreshCookie(res, session.refreshToken);
    res.status(201).json({
      data: {
        user: serializeUser(user),
        accessToken: session.accessToken,
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      },
    });
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[refreshCookieName] as string | undefined;
    if (!token) {
      throw new AppError(401, 'REFRESH_TOKEN_REQUIRED', 'Sessão não encontrada.');
    }

    const payload = await verifyRefreshToken(token);
    const tokenHash = hashToken(token);
    const currentSession = await prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !currentSession ||
      currentSession.revokedAt ||
      currentSession.expiresAt <= new Date() ||
      currentSession.userId !== payload.sub
    ) {
      clearRefreshCookie(res);
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Sessão inválida ou expirada.');
    }

    const nextRefresh = await signRefreshToken(currentSession.userId);
    const accessToken = await signAccessToken({
      userId: currentSession.user.id,
      householdId: currentSession.user.householdId,
      role: currentSession.user.role,
    });

    await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshSession.updateMany({
        where: { id: currentSession.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'A sessão já foi renovada. Entre novamente.');
      }
      await tx.refreshSession.create({
        data: {
          userId: currentSession.userId,
          tokenHash: hashToken(nextRefresh.token),
          expiresAt: nextRefresh.expiresAt,
        },
      });
    });

    setRefreshCookie(res, nextRefresh.token);
    res.json({ data: { accessToken, expiresIn: env.ACCESS_TOKEN_TTL_SECONDS } });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[refreshCookieName] as string | undefined;
    if (token) {
      await prisma.refreshSession.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    clearRefreshCookie(res);
    res.status(204).send();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({
      where: { id: req.auth.userId, householdId: req.auth.householdId },
      include: { household: true },
    });
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Usuário não encontrado.');
    }
    res.json({
      data: {
        user: serializeUser(user),
        household: serializeHousehold(user.household),
      },
    });
  }),
);
