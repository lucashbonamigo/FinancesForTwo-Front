import { z } from 'zod';

export const CATEGORIES = [
  'IPTU',
  'IPVA',
  'Manutenção (Carro/Moto)',
  'Cursos',
  'Esportes',
  'Lazer',
  'Compras',
  'Presentes',
] as const;

export const GOAL_CATEGORIES = ['Casamento', 'Investimentos'] as const;
export const PARTNERS = ['LUCAS', 'STEFANI', 'CONJUNTO'] as const;

export const idSchema = z.uuid('Identificador inválido.');
export const partnerSchema = z.enum(PARTNERS);
export const categorySchema = z.enum(CATEGORIES);
export const goalCategorySchema = z.enum(GOAL_CATEGORIES);
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use o formato YYYY-MM.');

export const moneySchema = z
  .union([z.number(), z.string()])
  .transform((value) => (typeof value === 'string' ? Number(value.replace(',', '.')) : value))
  .pipe(z.number().finite().positive().max(9_999_999_999.99))
  .transform((value) => Math.round(value * 100) / 100);

export const nonNegativeMoneySchema = z
  .union([z.number(), z.string()])
  .transform((value) => (typeof value === 'string' ? Number(value.replace(',', '.')) : value))
  .pipe(z.number().finite().nonnegative().max(9_999_999_999.99))
  .transform((value) => Math.round(value * 100) / 100);

export const passwordSchema = z
  .string()
  .min(10, 'A senha deve ter ao menos 10 caracteres.')
  .max(128, 'A senha deve ter no máximo 128 caracteres.')
  .regex(/[a-z]/, 'A senha deve conter uma letra minúscula.')
  .regex(/[A-Z]/, 'A senha deve conter uma letra maiúscula.')
  .regex(/\d/, 'A senha deve conter um número.');

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const idParamsSchema = z.object({ id: idSchema });

export function parseDate(value: string): Date {
  let year: number;
  let month: number;
  let day: number;

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);

  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else if (br) {
    day = Number(br[1]);
    month = Number(br[2]);
    year = Number(br[3]);
  } else {
    throw new Error('Use DD/MM/AAAA ou YYYY-MM-DD.');
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error('Data inexistente.');
  }

  return date;
}

export const dateSchema = z.string().transform((value, context) => {
  try {
    return parseDate(value);
  } catch (error) {
    context.addIssue({
      code: 'custom',
      message: error instanceof Error ? error.message : 'Data inválida.',
    });
    return z.NEVER;
  }
});

export function formatDateBR(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getUTCFullYear()}`;
}

export function monthFromDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function daysUntil(date: Date): number {
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.ceil((date.getTime() - todayUtc) / 86_400_000);
}

export function paginationMeta(page: number, limit: number, total: number) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
