import type { NextFunction, Request, Response } from 'express';
import { UserRole } from '@prisma/client';
import { verifyAccessToken } from '../lib/jwt.js';
import { AppError } from '../shared/app-error.js';

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authorization = req.headers.authorization;
    const [scheme, token] = authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Informe o token Bearer de acesso.');
    }

    const payload = await verifyAccessToken(token);
    req.auth = {
      userId: payload.sub,
      householdId: payload.householdId,
      role: payload.role,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireOwner(req: Request, _res: Response, next: NextFunction): void {
  if (req.auth.role !== UserRole.OWNER) {
    next(new AppError(403, 'OWNER_REQUIRED', 'Apenas o responsável pelo casal pode executar esta ação.'));
    return;
  }
  next();
}
