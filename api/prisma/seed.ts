import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { MovementSource, PrismaClient, UserRole } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.SEED_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_USER_PASSWORD;
  const name = process.env.SEED_USER_NAME?.trim() || 'Lucas';

  if (!email || !password) {
    console.log('Seed ignorado: defina SEED_USER_EMAIL e SEED_USER_PASSWORD para criar o usuário inicial.');
    return;
  }
  if (password.length < 10) {
    throw new Error('SEED_USER_PASSWORD deve ter ao menos 10 caracteres.');
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log('Seed ignorado: o usuário inicial já existe.');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date();
  const monthReference = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  await prisma.$transaction(async (tx) => {
    const household = await tx.household.create({
      data: {
        name: 'Finanças a Dois',
        partner1Name: 'Lucas',
        partner2Name: 'Stefani',
        monthReference,
      },
    });
    const user = await tx.user.create({
      data: {
        householdId: household.id,
        name,
        email,
        passwordHash,
        role: UserRole.OWNER,
      },
    });
    await tx.balanceMovement.create({
      data: {
        householdId: household.id,
        actorId: user.id,
        source: MovementSource.OPENING_BALANCE,
        sourceId: household.id,
        description: 'Criação do casal',
        lucasDelta: 0,
        stefaniDelta: 0,
      },
    });
  });

  console.log('Usuário inicial criado com sucesso.');
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
