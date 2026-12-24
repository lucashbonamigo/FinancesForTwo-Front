import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, Loader2, X } from 'lucide-react';
import {
  CoupleData,
  DebtPlan,
  FinancialTimelineMonth,
  Goal,
  IncomeItem,
  Partner,
  UpcomingBill,
} from './types/finance';
import { Navbar, ActiveTabType } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { Incomes } from './components/Incomes';
import { Goals } from './components/Goals';
import { Debts } from './components/Debts';
import { AccountMenu } from './components/AccountMenu';
import { financeApi, errorMessage, type NewGoalInput } from './lib/api';

interface FinanceData {
  couple: CoupleData;
  incomes: IncomeItem[];
  goals: Goal[];
  debtPlans: DebtPlan[];
  upcomingBills: UpcomingBill[];
}

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

async function fetchFinanceData(): Promise<FinanceData> {
  const [couple, incomes, goals, debtPlans, upcomingBills] = await Promise.all([
    financeApi.getHousehold(),
    financeApi.listIncomes(),
    financeApi.listGoals(),
    financeApi.listDebts(),
    financeApi.listBills(),
  ]);
  return { couple, incomes, goals, debtPlans, upcomingBills };
}

export function FinanceApp() {
  const [activeTab, setActiveTab] = useState<ActiveTabType>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);

  const [data, setData] = useState<FinanceData | null>(null);
  const [timelineData, setTimelineData] = useState<FinancialTimelineMonth[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedMonthRef = useRef(selectedMonth);
  const timelineRequestRef = useRef(0);

  useEffect(() => {
    selectedMonthRef.current = selectedMonth;
  }, [selectedMonth]);

  const loadData = useCallback(async () => {
    setData(await fetchFinanceData());
  }, []);

  const loadTimeline = useCallback(async (month: string) => {
    const requestId = ++timelineRequestRef.current;
    const timeline = await financeApi.getTimeline(month);
    // Ignora respostas antigas quando o usuário já trocou de mês.
    if (requestId === timelineRequestRef.current) {
      setTimelineData(timeline);
    }
  }, []);

  const initialLoad = useCallback(async () => {
    setLoadError(null);
    try {
      await loadData();
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, [loadData]);

  useEffect(() => {
    void initialLoad();
  }, [initialLoad]);

  useEffect(() => {
    loadTimeline(selectedMonth).catch(() => {
      // O gráfico é secundário; falhas aparecem na próxima ação ou recarga.
    });
  }, [selectedMonth, loadTimeline]);

  // Executa uma mutação no servidor e recarrega os dados, que são a fonte da verdade dos saldos.
  const mutate = useCallback(
    async (action: () => Promise<unknown>) => {
      setNotice(null);
      try {
        await action();
      } catch (error) {
        setNotice(errorMessage(error));
      }
      try {
        await Promise.all([loadData(), loadTimeline(selectedMonthRef.current)]);
      } catch (error) {
        setNotice((current) => current ?? errorMessage(error));
      }
    },
    [loadData, loadTimeline],
  );

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAF9] px-4">
        <div className="max-w-sm text-center bg-white rounded-3xl border border-slate-200 p-8 shadow-sm">
          <p className="text-sm font-bold text-slate-900">Não foi possível carregar seus dados</p>
          <p className="mt-2 text-xs text-slate-500">{loadError}</p>
          <button
            type="button"
            onClick={() => void initialLoad()}
            className="mt-5 rounded-xl bg-brand-800 hover:bg-brand-900 text-white text-xs font-bold px-5 py-2.5 cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAF9]">
        <div className="flex items-center gap-3 text-slate-500 text-sm font-semibold">
          <Loader2 className="w-5 h-5 animate-spin" />
          Carregando suas finanças...
        </div>
      </div>
    );
  }

  const { couple, incomes, goals, debtPlans, upcomingBills } = data;

  // Entradas
  const handleAddIncome = (income: Omit<IncomeItem, 'id'>) => mutate(() => financeApi.createIncome(income));
  const handleDeleteIncome = (id: string) => mutate(() => financeApi.deleteIncome(id));
  const handleToggleIncomeReceived = (id: string) => {
    const income = incomes.find((item) => item.id === id);
    if (!income) return;
    return mutate(() => financeApi.setIncomeReceived(id, !income.isReceived));
  };

  // Metas
  const handleAddGoal = (goal: NewGoalInput) => mutate(() => financeApi.createGoal(goal));
  const handleDeleteGoal = (goalId: string) => mutate(() => financeApi.deleteGoal(goalId));
  const handleAddContribution = (goalId: string, amount: number, contributor: Partner) =>
    mutate(() => financeApi.addContribution(goalId, amount, contributor));

  // Contas e dívidas
  const handleAddDebtPlan = (debt: Omit<DebtPlan, 'id' | 'installmentAmount'>) =>
    mutate(() => financeApi.createDebt(debt));
  const handlePayDebtInstallment = (debtId: string) => mutate(() => financeApi.payDebtInstallment(debtId));
  const handleDeleteDebtPlan = (debtId: string) => mutate(() => financeApi.deleteDebt(debtId));
  const handleToggleBillPaid = (billId: string) => {
    const bill = upcomingBills.find((item) => item.id === billId);
    if (!bill) return;
    return mutate(() => financeApi.setBillPaid(billId, !bill.isPaid));
  };
  const handleAddBill = (bill: Omit<UpcomingBill, 'id'>) => mutate(() => financeApi.createBill(bill));
  const handleDeleteBill = (billId: string) => mutate(() => financeApi.deleteBill(billId));

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAF9] text-slate-900 selection:bg-brand-100 selection:text-brand-900">
      <Navbar
        couple={couple}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        onOpenNewIncome={() => setActiveTab('incomes')}
        accountSlot={<AccountMenu />}
      />

      {notice && (
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Fechar aviso"
              className="shrink-0 text-rose-700 hover:text-rose-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
        {activeTab === 'dashboard' && (
          <Dashboard
            couple={couple}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            timelineData={timelineData}
            goals={goals}
            upcomingBills={upcomingBills}
            debtPlans={debtPlans}
            incomes={incomes}
            onToggleBillPaid={handleToggleBillPaid}
            onPayDebtInstallment={handlePayDebtInstallment}
            onNavigateTab={(tab) => setActiveTab(tab)}
            partner1Name={couple.partner1.name}
            partner2Name={couple.partner2.name}
          />
        )}

        {activeTab === 'incomes' && (
          <Incomes
            incomes={incomes}
            onAddIncome={handleAddIncome}
            onDeleteIncome={handleDeleteIncome}
            onToggleReceived={handleToggleIncomeReceived}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            partner1Name={couple.partner1.name}
            partner2Name={couple.partner2.name}
          />
        )}

        {activeTab === 'goals' && (
          <Goals
            goals={goals}
            onAddGoal={handleAddGoal}
            onDeleteGoal={handleDeleteGoal}
            onAddContribution={handleAddContribution}
            partner1Name={couple.partner1.name}
            partner2Name={couple.partner2.name}
          />
        )}

        {activeTab === 'debts' && (
          <Debts
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            debtPlans={debtPlans}
            onAddDebtPlan={handleAddDebtPlan}
            onPayDebtInstallment={handlePayDebtInstallment}
            onDeleteDebtPlan={handleDeleteDebtPlan}
            upcomingBills={upcomingBills}
            onToggleBillPaid={handleToggleBillPaid}
            onAddBill={handleAddBill}
            onDeleteBill={handleDeleteBill}
            partner1Name={couple.partner1.name}
            partner2Name={couple.partner2.name}
          />
        )}
      </main>

      <footer className="border-t border-slate-200/80 bg-white py-6 mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-full bg-pink-100 flex items-center justify-center text-pink-600">
              <Heart className="w-3 h-3 fill-pink-500" />
            </div>
            <span className="font-semibold text-slate-700">
              Finanças a Dois • Controle Financeiro de {couple.partner1.name} & {couple.partner2.name}
            </span>
          </div>

          <div className="flex items-center gap-4 text-[11px]">
            <span>Visão Geral</span>
            <span>•</span>
            <span>Entradas</span>
            <span>•</span>
            <span>Metas</span>
            <span>•</span>
            <span>Contas e Dívidas</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
