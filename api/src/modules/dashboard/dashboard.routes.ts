import { Router } from 'express';
import { TransactionType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { asyncHandler } from '../../shared/async-handler.js';
import { AppError } from '../../shared/app-error.js';
import {
  serializeBill,
  serializeDebt,
  serializeGoal,
  serializeHousehold,
  serializeIncome,
} from '../../shared/serializers.js';
import { monthSchema } from '../../shared/validation.js';

export const dashboardRouter = Router();

const querySchema = z.object({ month: monthSchema.optional() });

type TimelineItem = {
  month: string;
  fullMonth: string;
  isProjected: boolean;
  entradas: number;
  gastos: number;
  saldoLiquido: number;
  saldoAcumulado: number;
};

function addMonths(month: string, offset: number): string {
  const [yearValue, monthValue] = month.split('-').map(Number);
  const date = new Date(Date.UTC(yearValue!, monthValue! - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function dateMonth(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [yearValue, monthValue] = month.split('-').map(Number);
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    .format(new Date(Date.UTC(yearValue!, monthValue! - 1, 1)))
    .replace('.', '');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

dashboardRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = querySchema.parse(req.query);
    const household = await prisma.household.findUnique({ where: { id: req.auth.householdId } });
    if (!household) throw new AppError(404, 'HOUSEHOLD_NOT_FOUND', 'Casal não encontrado.');

    const selectedMonth = query.month ?? household.monthReference;
    const months = Array.from({ length: 12 }, (_, index) => addMonths(selectedMonth, index - 5));
    const firstMonth = months[0]!;
    const lastMonth = months.at(-1)!;

    const [incomes, transactions, bills, debts, debtPayments, goals, contributions] = await Promise.all([
      prisma.income.findMany({
        where: { householdId: req.auth.householdId, month: { gte: firstMonth, lte: lastMonth } },
        orderBy: { date: 'desc' },
      }),
      prisma.financialTransaction.findMany({
        where: { householdId: req.auth.householdId, month: { gte: firstMonth, lte: lastMonth } },
      }),
      prisma.bill.findMany({
        where: { householdId: req.auth.householdId, month: { gte: firstMonth, lte: lastMonth } },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.debtPlan.findMany({
        where: { householdId: req.auth.householdId },
        include: { payments: { orderBy: { installmentNumber: 'desc' } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.debtPayment.findMany({ where: { householdId: req.auth.householdId } }),
      prisma.goal.findMany({
        where: { householdId: req.auth.householdId },
        include: { contributions: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.goalContribution.findMany({
        where: { householdId: req.auth.householdId, date: { gte: new Date(`${firstMonth}-01T00:00:00Z`) } },
      }),
    ]);

    const items = new Map<string, TimelineItem>();
    for (const month of months) {
      items.set(month, {
        month: monthLabel(month),
        fullMonth: month,
        isProjected: month > selectedMonth,
        entradas: 0,
        gastos: 0,
        saldoLiquido: 0,
        saldoAcumulado: 0,
      });
    }

    for (const income of incomes) {
      const item = items.get(income.month);
      if (item && (income.isReceived || income.month > selectedMonth)) item.entradas += Number(income.amount);
    }
    for (const transaction of transactions) {
      const item = items.get(transaction.month);
      if (!item) continue;
      if (transaction.type === TransactionType.INCOME) item.entradas += Number(transaction.amount);
      else item.gastos += Number(transaction.amount);
    }
    for (const bill of bills) {
      const item = items.get(bill.month);
      if (item && (bill.isPaid || bill.month >= selectedMonth)) item.gastos += Number(bill.amount);
    }
    for (const payment of debtPayments) {
      const item = items.get(dateMonth(payment.paidAt));
      if (item) item.gastos += Number(payment.amount);
    }
    for (const contribution of contributions) {
      const item = items.get(contribution.referenceMonth ?? dateMonth(contribution.date));
      if (item) item.gastos += Number(contribution.amount);
    }

    for (const debt of debts) {
      for (let installment = debt.paidInstallments; installment < debt.totalInstallments; installment += 1) {
        const dueMonth = addMonths(debt.startMonth, installment);
        const item = items.get(dueMonth);
        if (!item || dueMonth < selectedMonth) continue;
        const amount =
          installment + 1 === debt.totalInstallments
            ? Number(debt.totalAmount) - Number(debt.installmentAmount) * installment
            : Number(debt.installmentAmount);
        item.gastos += Math.max(0, amount);
      }
    }

    for (const goal of goals) {
      if (!goal.isAutomatic || !goal.monthlyAmount) continue;
      let remaining = Math.max(0, Number(goal.targetAmount) - Number(goal.currentAmount));
      for (const month of months) {
        if (month < selectedMonth || remaining <= 0) continue;
        const alreadyProcessed = goal.contributions.some((contribution) => contribution.referenceMonth === month);
        if (!alreadyProcessed) {
          const projectedContribution = Math.min(Number(goal.monthlyAmount), remaining);
          items.get(month)!.gastos += projectedContribution;
          remaining -= projectedContribution;
        }
      }
    }

    const timeline = months.map((month) => {
      const item = items.get(month)!;
      item.entradas = round(item.entradas);
      item.gastos = round(item.gastos);
      item.saldoLiquido = round(item.entradas - item.gastos);
      return item;
    });

    const selectedIndex = months.indexOf(selectedMonth);
    const currentBalance = Number(household.partner1Balance) + Number(household.partner2Balance);
    timeline[selectedIndex]!.saldoAcumulado = round(currentBalance);
    for (let index = selectedIndex + 1; index < timeline.length; index += 1) {
      timeline[index]!.saldoAcumulado = round(timeline[index - 1]!.saldoAcumulado + timeline[index]!.saldoLiquido);
    }
    for (let index = selectedIndex - 1; index >= 0; index -= 1) {
      timeline[index]!.saldoAcumulado = round(timeline[index + 1]!.saldoAcumulado - timeline[index + 1]!.saldoLiquido);
    }

    const selected = timeline[selectedIndex]!;
    res.json({
      data: {
        household: serializeHousehold(household),
        month: selectedMonth,
        summary: {
          income: selected.entradas,
          expenses: selected.gastos,
          net: selected.saldoLiquido,
          balance: round(currentBalance),
        },
        timeline,
        incomes: incomes.filter((item) => item.month === selectedMonth).map(serializeIncome),
        goals: goals.map(serializeGoal),
        debts: debts.map(serializeDebt),
        bills: bills.filter((item) => item.month === selectedMonth).map(serializeBill),
      },
    });
  }),
);
