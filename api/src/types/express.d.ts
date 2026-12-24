import type { UserRole } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      auth: {
        userId: string;
        householdId: string;
        role: UserRole;
      };
    }
  }
}

export {};
