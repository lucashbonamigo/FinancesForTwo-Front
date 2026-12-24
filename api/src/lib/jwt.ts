import { createHash, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { UserRole } from '@prisma/client';
import { env } from '../config/env.js';
import { AppError } from '../shared/app-error.js';

const issuer = 'financas-a-dois-api';
const accessAudience = 'financas-a-dois-web';
const refreshAudience = 'financas-a-dois-refresh';
const accessSecret = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const refreshSecret = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export interface AccessTokenPayload extends JWTPayload {
  sub: string;
  householdId: string;
  role: UserRole;
  type: 'access';
}

export interface RefreshTokenPayload extends JWTPayload {
  sub: string;
  jti: string;
  type: 'refresh';
}

export async function signAccessToken(input: {
  userId: string;
  householdId: string;
  role: UserRole;
}): Promise<string> {
  return new SignJWT({
    householdId: input.householdId,
    role: input.role,
    type: 'access',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(input.userId)
    .setIssuer(issuer)
    .setAudience(accessAudience)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + env.ACCESS_TOKEN_TTL_SECONDS)
    .sign(accessSecret);
}

export async function signRefreshToken(userId: string): Promise<{ token: string; jti: string; expiresAt: Date }> {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
  const token = await new SignJWT({ type: 'refresh' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setJti(jti)
    .setIssuer(issuer)
    .setAudience(refreshAudience)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(refreshSecret);

  return { token, jti, expiresAt };
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, accessSecret, {
      issuer,
      audience: accessAudience,
      algorithms: ['HS256'],
    });

    if (
      payload.type !== 'access' ||
      typeof payload.sub !== 'string' ||
      typeof payload.householdId !== 'string' ||
      (payload.role !== 'OWNER' && payload.role !== 'MEMBER')
    ) {
      throw new Error('Payload inválido');
    }

    return payload as AccessTokenPayload;
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Token de acesso inválido ou expirado.');
  }
}

export async function verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, refreshSecret, {
      issuer,
      audience: refreshAudience,
      algorithms: ['HS256'],
    });

    if (payload.type !== 'refresh' || typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
      throw new Error('Payload inválido');
    }

    return payload as RefreshTokenPayload;
  } catch {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Sessão inválida ou expirada.');
  }
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
