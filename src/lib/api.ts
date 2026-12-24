import type {
  Category,
  CoupleData,
  DebitResponsible,
  DebtPlan,
  FinancialTimelineMonth,
  Goal,
  GoalCategory,
  GoalMonthlyDebitConfig,
  IncomeItem,
  Partner,
  PartnerProfile,
  UpcomingBill,
} from '../types/finance';

// ---------------------------------------------------------------------------
// Configuração e cliente HTTP
// ---------------------------------------------------------------------------

const API_URL = (import.meta.env?.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
const API_PREFIX = `${API_URL}/api/v1`;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Ocorreu um erro inesperado. Tente novamente.';
}

interface ListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface Envelope<T> {
  data: T;
  meta?: ListMeta;
}

interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  auth?: boolean;
  retry?: boolean;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

// O access token fica apenas em memória. O refresh token é um cookie HttpOnly.
let accessToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  sessionExpiredHandler = handler;
}

function buildError(status: number, payload: unknown): ApiError {
  const error = (payload as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
  let message = error?.message;

  if (Array.isArray(error?.details) && error.details.length > 0) {
    const fields = (error.details as Array<{ path?: string; message?: string }>)
      .map((item) => (item.path ? `${item.path}: ${item.message}` : item.message))
      .filter(Boolean)
      .join('; ');
    if (fields) message = `${message ?? 'Dados inválidos.'} ${fields}`;
  }

  if (!message) {
    if (status === 429) message = 'Muitas requisições. Aguarde um instante e tente novamente.';
    else if (status >= 500) message = 'O servidor está indisponível no momento. Tente novamente em instantes.';
    else message = 'Não foi possível concluir a operação.';
  }

  return new ApiError(status, error?.code ?? 'UNKNOWN_ERROR', message, error?.details);
}

async function request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<Envelope<T>> {
  const { body, query, auth = true, retry = true } = options;

  const search = query
    ? new URLSearchParams(
        Object.entries(query)
          .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
          .map(([key, value]) => [key, String(value)]),
      ).toString()
    : '';

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}${search ? `?${search}` : ''}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Não foi possível conectar ao servidor. Verifique sua conexão.');
  }

  if (response.status === 401 && auth && retry) {
    if (await refreshSession()) {
      return request<T>(method, path, { ...options, retry: false });
    }
    sessionExpiredHandler?.();
  }

  if (response.status === 204) {
    return { data: undefined as T };
  }

  let payload: unknown = null;
  try {
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw buildError(response.status, payload);
  }

  return payload as Envelope<T>;
}

async function listAll<TRaw>(path: string, query: Record<string, string | number | undefined> = {}): Promise<TRaw[]> {
  const items: TRaw[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const { data, meta } = await request<TRaw[]>('GET', path, { query: { ...query, page, limit: 100 } });
    items.push(...data);
    totalPages = meta?.totalPages ?? 1;
    page += 1;
  } while (page <= totalPages);

  return items;
}

// ---------------------------------------------------------------------------
// Autenticação
// ---------------------------------------------------------------------------

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'MEMBER';
  householdId: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  householdName?: string;
  partner1Name?: string;
  partner2Name?: string;
  partner1OpeningBalance?: number;
  partner2OpeningBalance?: number;
}

export interface AcceptInviteInput {
  token: string;
  name: string;
  email: string;
  password: string;
}

interface SessionResponse {
  user: AuthUser;
  accessToken: string;
}

export async function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const { data } = await request<{ accessToken: string }>('POST', '/auth/refresh', { auth: false });
        accessToken = data.accessToken;
        return true;
      } catch {
        accessToken = null;
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export const authApi = {
  async login(email: string, password: string): Promise<AuthUser> {
    const { data } = await request<SessionResponse>('POST', '/auth/login', {
      auth: false,
      body: { email, password },
    });
    accessToken = data.accessToken;
    return data.user;
  },

  async register(input: RegisterInput): Promise<AuthUser> {
    const { data } = await request<SessionResponse>('POST', '/auth/register', { auth: false, body: input });
    accessToken = data.accessToken;
    return data.user;
  },

  async acceptInvite(input: AcceptInviteInput): Promise<AuthUser> {
    const { data } = await request<SessionResponse>('POST', '/auth/accept-invite', { auth: false, body: input });
    accessToken = data.accessToken;
    return data.user;
  },

  async restoreSession(): Promise<AuthUser | null> {
    if (!(await refreshSession())) return null;
    const { data } = await request<{ user: AuthUser }>('GET', '/auth/me');
    return data.user;
  },

  async logout(): Promise<void> {
    try {
      await request<void>('POST', '/auth/logout', { auth: false });
    } finally {
      accessToken = null;
    }
  },

  async createInvitation(email?: string): Promise<{ token: string; expiresAt: string }> {
    const { data } = await request<{ token: string; expiresAt: string }>('POST', '/household/invitations', {
      body: email ? { email } : {},
    });
    return data;
  },
};

// ---------------------------------------------------------------------------
// Tipos brutos retornados pela API e conversão para os tipos do front
// ---------------------------------------------------------------------------

interface RawIncome {
  id: string;
  description: string;
  amount: number;
  date: string;
  month: string;
  recipient: Partner;
  category: string | null;
  notes: string | null;
  isReceived: boolean;
}

interface RawContribution {
  id: string;
  contributor: Partner;
  amount: number;
  date: string;
}

interface RawGoal {
  id: string;
  title: string;
  category: GoalCategory;
  targetAmount: number;
  currentAmount: number;
  targetDate: string;
  debitConfig: {
    monthlyAmount: number;
    responsible: DebitResponsible;
    lucasAmount: number | null;
    stefaniAmount: number | null;
    isAutomatic: boolean;
  } | null;
  contributions?: RawContribution[];
}

interface RawDebt {
  id: string;
  title: string;
  totalAmount: number;
  totalInstallments: number;
  installmentAmount: number;
  paidInstallments: number;
  startMonth: string;
  category: string;
  responsible: Partner;
  notes: string | null;
}

interface RawBill {
  id: string;
  title: string;
  category: string;
  amount: number;
  dueDate: string;
  month: string;
  daysUntilDue: number;
  responsible: Partner;
  isPaid: boolean;
}

interface RawHousehold {
  partner1: PartnerProfile;
  partner2: PartnerProfile;
  jointBalance: number;
  monthReference: string;
}

interface RawTimelineItem {
  fullMonth: string;
  isProjected: boolean;
  entradas: number;
  gastos: number;
  saldoLiquido: number;
  saldoAcumulado: number;
}

const toIncome = (raw: RawIncome): IncomeItem => ({
  id: raw.id,
  description: raw.description,
  amount: raw.amount,
  date: raw.date,
  month: raw.month,
  recipient: raw.recipient,
  category: (raw.category ?? undefined) as Category | undefined,
  notes: raw.notes ?? undefined,
  isReceived: raw.isReceived,
});

const toGoal = (raw: RawGoal): Goal => {
  const config = raw.debitConfig;
  const debitConfig: GoalMonthlyDebitConfig | undefined = config
    ? {
        monthlyAmount: config.monthlyAmount,
        responsible: config.responsible,
        lucasAmount: config.lucasAmount ?? undefined,
        stefaniAmount: config.stefaniAmount ?? undefined,
        isAutomatic: config.isAutomatic,
      }
    : undefined;

  return {
    id: raw.id,
    title: raw.title,
    category: raw.category,
    targetAmount: raw.targetAmount,
    currentAmount: raw.currentAmount,
    targetDate: raw.targetDate,
    debitConfig,
    contributions: (raw.contributions ?? []).map((item) => ({
      id: item.id,
      contributor: item.contributor,
      amount: item.amount,
      date: item.date,
    })),
  };
};

const toDebt = (raw: RawDebt): DebtPlan => ({
  id: raw.id,
  title: raw.title,
  totalAmount: raw.totalAmount,
  totalInstallments: raw.totalInstallments,
  installmentAmount: raw.installmentAmount,
  paidInstallments: raw.paidInstallments,
  startMonth: raw.startMonth,
  category: raw.category as Category,
  responsible: raw.responsible,
  notes: raw.notes ?? undefined,
});

const toBill = (raw: RawBill): UpcomingBill => ({
  id: raw.id,
  title: raw.title,
  category: raw.category as Category,
  amount: raw.amount,
  dueDate: raw.dueDate,
  month: raw.month,
  daysUntilDue: raw.daysUntilDue,
  responsible: raw.responsible,
  isPaid: raw.isPaid,
});

const toCouple = (raw: RawHousehold): CoupleData => ({
  partner1: raw.partner1,
  partner2: raw.partner2,
  jointBalance: raw.jointBalance,
  monthReference: raw.monthReference,
});

const SHORT_MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function timelineLabel(fullMonth: string, selectedMonth: string, isProjected: boolean): string {
  const [year, month] = fullMonth.split('-');
  const base = `${SHORT_MONTHS[Number(month) - 1] ?? month}/${(year ?? '').slice(2)}`;
  if (isProjected) return `${base} (Proj.)`;
  if (fullMonth === selectedMonth) return `${base} (Atual)`;
  return base;
}

// ---------------------------------------------------------------------------
// Operações do domínio financeiro
// ---------------------------------------------------------------------------

export interface NewGoalInput extends Omit<Goal, 'id' | 'contributions'> {
  initialContribution?: number;
  contributor?: Partner;
}

export const financeApi = {
  async getHousehold(): Promise<CoupleData> {
    const { data } = await request<RawHousehold>('GET', '/household');
    return toCouple(data);
  },

  async getTimeline(month: string): Promise<FinancialTimelineMonth[]> {
    const { data } = await request<{ timeline: RawTimelineItem[] }>('GET', '/dashboard', { query: { month } });
    return data.timeline.map((item) => ({
      month: timelineLabel(item.fullMonth, month, item.isProjected),
      fullMonth: item.fullMonth,
      isProjected: item.isProjected,
      entradas: item.entradas,
      gastos: item.gastos,
      saldoLiquido: item.saldoLiquido,
      saldoAcumulado: item.saldoAcumulado,
    }));
  },

  // Entradas
  async listIncomes(): Promise<IncomeItem[]> {
    return (await listAll<RawIncome>('/incomes')).map(toIncome);
  },
  async createIncome(input: Omit<IncomeItem, 'id'>): Promise<void> {
    await request('POST', '/incomes', {
      body: {
        description: input.description,
        amount: input.amount,
        date: input.date,
        month: input.month,
        recipient: input.recipient,
        category: input.category ?? null,
        notes: input.notes ?? null,
        isReceived: input.isReceived ?? false,
      },
    });
  },
  async setIncomeReceived(id: string, isReceived: boolean): Promise<void> {
    await request('PATCH', `/incomes/${id}/status`, { body: { isReceived } });
  },
  async deleteIncome(id: string): Promise<void> {
    await request('DELETE', `/incomes/${id}`);
  },

  // Metas
  async listGoals(): Promise<Goal[]> {
    return (await listAll<RawGoal>('/goals')).map(toGoal);
  },
  async createGoal(input: NewGoalInput): Promise<void> {
    const config = input.debitConfig;
    await request('POST', '/goals', {
      body: {
        title: input.title,
        category: input.category,
        targetAmount: input.targetAmount,
        targetDate: input.targetDate,
        debitConfig: config
          ? {
              monthlyAmount: config.monthlyAmount,
              responsible: config.responsible,
              lucasAmount: config.responsible === 'AMBOS' ? config.lucasAmount : undefined,
              stefaniAmount: config.responsible === 'AMBOS' ? config.stefaniAmount : undefined,
              isAutomatic: config.isAutomatic,
            }
          : undefined,
        initialContribution: input.initialContribution ?? 0,
        contributor: input.contributor ?? 'CONJUNTO',
      },
    });
  },
  async addContribution(goalId: string, amount: number, contributor: Partner): Promise<void> {
    await request('POST', `/goals/${goalId}/contributions`, { body: { amount, contributor } });
  },
  async deleteGoal(id: string): Promise<void> {
    await request('DELETE', `/goals/${id}`);
  },

  // Dívidas parceladas
  async listDebts(): Promise<DebtPlan[]> {
    return (await listAll<RawDebt>('/debts')).map(toDebt);
  },
  async createDebt(input: Omit<DebtPlan, 'id' | 'installmentAmount'>): Promise<void> {
    await request('POST', '/debts', {
      body: {
        title: input.title,
        totalAmount: input.totalAmount,
        totalInstallments: input.totalInstallments,
        paidInstallments: input.paidInstallments,
        startMonth: input.startMonth,
        category: input.category,
        responsible: input.responsible,
        notes: input.notes ?? null,
      },
    });
  },
  async payDebtInstallment(id: string): Promise<void> {
    await request('POST', `/debts/${id}/payments`, { body: {} });
  },
  async deleteDebt(id: string): Promise<void> {
    await request('DELETE', `/debts/${id}`);
  },

  // Contas
  async listBills(): Promise<UpcomingBill[]> {
    return (await listAll<RawBill>('/bills')).map(toBill);
  },
  async createBill(input: Omit<UpcomingBill, 'id'>): Promise<void> {
    await request('POST', '/bills', {
      body: {
        title: input.title,
        category: input.category,
        amount: input.amount,
        dueDate: input.dueDate,
        month: input.month,
        responsible: input.responsible,
        isPaid: input.isPaid,
      },
    });
  },
  async setBillPaid(id: string, isPaid: boolean): Promise<void> {
    await request('PATCH', `/bills/${id}/status`, { body: { isPaid } });
  },
  async deleteBill(id: string): Promise<void> {
    await request('DELETE', `/bills/${id}`);
  },
};
