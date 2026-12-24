import type {
  BalanceMovement,
  Bill,
  DebtPayment,
  DebtPlan,
  FinancialTransaction,
  Goal,
  GoalContribution,
  Household,
  Income,
  User,
} from '@prisma/client';
import { daysUntil, formatDateBR } from './validation.js';

const toNumber = (value: { toString(): string } | number): number => Number(value.toString());

export function serializeUser(user: Pick<User, 'id' | 'name' | 'email' | 'role' | 'householdId' | 'createdAt'>) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    householdId: user.householdId,
    createdAt: user.createdAt.toISOString(),
  };
}

export function serializeHousehold(household: Household) {
  const partner1Balance = toNumber(household.partner1Balance);
  const partner2Balance = toNumber(household.partner2Balance);

  return {
    id: household.id,
    name: household.name,
    partner1: {
      id: 'usr_lucas',
      name: household.partner1Name,
      avatarColor: household.partner1AvatarColor,
      currentBalance: partner1Balance,
    },
    partner2: {
      id: 'usr_stefani',
      name: household.partner2Name,
      avatarColor: household.partner2AvatarColor,
      currentBalance: partner2Balance,
    },
    jointBalance: Math.round((partner1Balance + partner2Balance) * 100) / 100,
    monthReference: household.monthReference,
    createdAt: household.createdAt.toISOString(),
    updatedAt: household.updatedAt.toISOString(),
  };
}

export function serializeIncome(income: Income) {
  return {
    id: income.id,
    description: income.description,
    amount: toNumber(income.amount),
    date: formatDateBR(income.date),
    month: income.month,
    recipient: income.recipient,
    category: income.category,
    notes: income.notes,
    isReceived: income.isReceived,
    createdAt: income.createdAt.toISOString(),
    updatedAt: income.updatedAt.toISOString(),
  };
}

export function serializeContribution(contribution: GoalContribution) {
  return {
    id: contribution.id,
    contributor: contribution.contributor,
    amount: toNumber(contribution.amount),
    lucasAmount: contribution.lucasAmount ? toNumber(contribution.lucasAmount) : null,
    stefaniAmount: contribution.stefaniAmount ? toNumber(contribution.stefaniAmount) : null,
    date: formatDateBR(contribution.date),
    isAutomatic: contribution.isAutomatic,
    referenceMonth: contribution.referenceMonth,
    createdAt: contribution.createdAt.toISOString(),
  };
}

export function serializeGoal(goal: Goal & { contributions?: GoalContribution[] }) {
  const debitConfig = goal.monthlyAmount
    ? {
        monthlyAmount: toNumber(goal.monthlyAmount),
        responsible: goal.debitResponsible,
        lucasAmount: goal.lucasAmount ? toNumber(goal.lucasAmount) : null,
        stefaniAmount: goal.stefaniAmount ? toNumber(goal.stefaniAmount) : null,
        isAutomatic: goal.isAutomatic,
      }
    : null;

  return {
    id: goal.id,
    title: goal.title,
    category: goal.category,
    targetAmount: toNumber(goal.targetAmount),
    currentAmount: toNumber(goal.currentAmount),
    targetDate: goal.targetDate,
    debitConfig,
    contributions: goal.contributions?.map(serializeContribution),
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  };
}

export function serializeDebtPayment(payment: DebtPayment) {
  return {
    id: payment.id,
    installmentNumber: payment.installmentNumber,
    amount: toNumber(payment.amount),
    paidAt: formatDateBR(payment.paidAt),
    createdAt: payment.createdAt.toISOString(),
  };
}

export function serializeDebt(debt: DebtPlan & { payments?: DebtPayment[] }) {
  return {
    id: debt.id,
    title: debt.title,
    totalAmount: toNumber(debt.totalAmount),
    totalInstallments: debt.totalInstallments,
    installmentAmount: toNumber(debt.installmentAmount),
    paidInstallments: debt.paidInstallments,
    startMonth: debt.startMonth,
    category: debt.category,
    responsible: debt.responsible,
    notes: debt.notes,
    payments: debt.payments?.map(serializeDebtPayment),
    createdAt: debt.createdAt.toISOString(),
    updatedAt: debt.updatedAt.toISOString(),
  };
}

export function serializeBill(bill: Bill) {
  return {
    id: bill.id,
    title: bill.title,
    category: bill.category,
    amount: toNumber(bill.amount),
    dueDate: formatDateBR(bill.dueDate),
    month: bill.month,
    daysUntilDue: daysUntil(bill.dueDate),
    responsible: bill.responsible,
    isPaid: bill.isPaid,
    paidAt: bill.paidAt ? formatDateBR(bill.paidAt) : null,
    createdAt: bill.createdAt.toISOString(),
    updatedAt: bill.updatedAt.toISOString(),
  };
}

export function serializeTransaction(transaction: FinancialTransaction) {
  return {
    id: transaction.id,
    title: transaction.title,
    amount: toNumber(transaction.amount),
    category: transaction.category,
    type: transaction.type,
    paidBy: transaction.paidBy,
    date: formatDateBR(transaction.date),
    month: transaction.month,
    notes: transaction.notes,
    createdAt: transaction.createdAt.toISOString(),
    updatedAt: transaction.updatedAt.toISOString(),
  };
}

export function serializeMovement(movement: BalanceMovement & { actor?: Pick<User, 'id' | 'name'> | null }) {
  return {
    id: movement.id,
    source: movement.source,
    sourceId: movement.sourceId,
    description: movement.description,
    lucasDelta: toNumber(movement.lucasDelta),
    stefaniDelta: toNumber(movement.stefaniDelta),
    totalDelta: toNumber(movement.lucasDelta) + toNumber(movement.stefaniDelta),
    actor: movement.actor ?? null,
    createdAt: movement.createdAt.toISOString(),
  };
}
