import { MovementSource, Partner, Prisma } from '@prisma/client';

type TransactionClient = Prisma.TransactionClient;
type MoneyValue = Prisma.Decimal | number | string;

export interface BalanceDelta {
  lucasDelta: Prisma.Decimal;
  stefaniDelta: Prisma.Decimal;
}

function fromCents(cents: number): Prisma.Decimal {
  return new Prisma.Decimal(cents).div(100);
}

export function allocateBalance(amount: MoneyValue, partner: Partner, direction: 1 | -1): BalanceDelta {
  const cents = new Prisma.Decimal(amount).mul(100).toDecimalPlaces(0).toNumber();
  const signed = (value: number) => fromCents(value * direction);

  if (partner === Partner.LUCAS) {
    return { lucasDelta: signed(cents), stefaniDelta: fromCents(0) };
  }

  if (partner === Partner.STEFANI) {
    return { lucasDelta: fromCents(0), stefaniDelta: signed(cents) };
  }

  const stefaniCents = Math.floor(cents / 2);
  const lucasCents = cents - stefaniCents;
  return {
    lucasDelta: signed(lucasCents),
    stefaniDelta: signed(stefaniCents),
  };
}

export function createBalanceDelta(
  lucasAmount: MoneyValue,
  stefaniAmount: MoneyValue,
  direction: 1 | -1,
): BalanceDelta {
  return {
    lucasDelta: new Prisma.Decimal(lucasAmount).mul(direction),
    stefaniDelta: new Prisma.Decimal(stefaniAmount).mul(direction),
  };
}

export function combineDeltas(...deltas: BalanceDelta[]): BalanceDelta {
  return deltas.reduce<BalanceDelta>(
    (total, delta) => ({
      lucasDelta: total.lucasDelta.add(delta.lucasDelta),
      stefaniDelta: total.stefaniDelta.add(delta.stefaniDelta),
    }),
    { lucasDelta: new Prisma.Decimal(0), stefaniDelta: new Prisma.Decimal(0) },
  );
}

export function reverseDelta(delta: BalanceDelta): BalanceDelta {
  return {
    lucasDelta: delta.lucasDelta.negated(),
    stefaniDelta: delta.stefaniDelta.negated(),
  };
}

export async function applyBalanceMovement(
  tx: TransactionClient,
  input: {
    householdId: string;
    actorId: string | null;
    source: MovementSource;
    sourceId: string;
    description: string;
    delta: BalanceDelta;
  },
): Promise<void> {
  if (input.delta.lucasDelta.isZero() && input.delta.stefaniDelta.isZero()) {
    return;
  }

  await tx.household.update({
    where: { id: input.householdId },
    data: {
      partner1Balance: { increment: input.delta.lucasDelta },
      partner2Balance: { increment: input.delta.stefaniDelta },
    },
  });

  await tx.balanceMovement.create({
    data: {
      householdId: input.householdId,
      actorId: input.actorId,
      source: input.source,
      sourceId: input.sourceId,
      description: input.description,
      lucasDelta: input.delta.lucasDelta,
      stefaniDelta: input.delta.stefaniDelta,
    },
  });
}
