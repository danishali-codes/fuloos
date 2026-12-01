import { shiftMonth, today, type Ledger, type Transaction } from "../domain.ts";

export interface CumulativePoint {
  day: number;
  amount: number;
}

export interface DailyCumulativeSeries {
  points: CumulativePoint[];
  daysInMonth: number;
  cutoffDay: number;
  totalSpent: number;
  budgetTarget: number;
  paceTargetAtCutoff: number;
  /** Positive means under budget pace (good); negative means over pace. */
  deltaVsPace: number;
}

export interface MonthlyCashflowBar {
  month: string;
  shortLabel: string;
  income: number;
  expense: number;
  net: number;
  savingsRatePct: number;
}

export interface ExpenseIntelligence {
  dailyAverage: number;
  projectedMonthEnd: number;
  daysElapsed: number;
  daysRemaining: number;
  topMerchant: { name: string; total: number; count: number } | null;
  recurringFixed: number;
  recurringSharePct: number;
  savingsRatePct: number;
}

function daysInYm(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function shortMonthLabel(ym: string): string {
  return new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
  });
}

/**
 * Builds a daily cumulative expense curve for `month` up to today (or end of month for past months),
 * paired with a linear budget pace target for comparing actual burn vs. expected pace.
 */
export function buildDailyCumulativeSeries(
  transactions: readonly Transaction[],
  month: string,
  budgetTarget: number,
  nowIso: string = today(),
): DailyCumulativeSeries {
  const daysInMonth = daysInYm(month);
  const nowMonth = nowIso.slice(0, 7);
  const cutoffDay =
    month === nowMonth
      ? Math.min(daysInMonth, Math.max(1, Number(nowIso.slice(8, 10)) || 1))
      : month < nowMonth
        ? daysInMonth
        : 1;

  const dailyTotals = new Array<number>(daysInMonth + 1).fill(0);
  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (tx.date.slice(0, 7) !== month) continue;
    const day = Number(tx.date.slice(8, 10));
    if (day >= 1 && day <= daysInMonth) {
      dailyTotals[day] += tx.amount;
    }
  }

  const points: CumulativePoint[] = [];
  let running = 0;
  for (let d = 1; d <= cutoffDay; d++) {
    running += dailyTotals[d];
    points.push({ day: d, amount: running });
  }

  const paceTargetAtCutoff =
    budgetTarget > 0 ? Math.round((budgetTarget * cutoffDay) / daysInMonth) : 0;
  const deltaVsPace = budgetTarget > 0 ? paceTargetAtCutoff - running : 0;

  return {
    points,
    daysInMonth,
    cutoffDay,
    totalSpent: running,
    budgetTarget,
    paceTargetAtCutoff,
    deltaVsPace,
  };
}

/**
 * Computes a trailing N-month income vs. expense bar series ending at `endMonth`.
 */
export function buildMonthlyCashflowBars(
  transactions: readonly Transaction[],
  endMonth: string,
  count = 6,
): MonthlyCashflowBar[] {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    months.push(shiftMonth(endMonth, -i));
  }
  const byMonth = new Map<string, { income: number; expense: number }>();
  for (const m of months) byMonth.set(m, { income: 0, expense: 0 });

  for (const tx of transactions) {
    const m = tx.date.slice(0, 7);
    const bucket = byMonth.get(m);
    if (!bucket) continue;
    if (tx.type === "income") bucket.income += tx.amount;
    else if (tx.type === "expense") bucket.expense += tx.amount;
  }

  return months.map((m) => {
    const b = byMonth.get(m)!;
    const net = b.income - b.expense;
    const savingsRatePct =
      b.income > 0 ? Math.round((net / b.income) * 100) : 0;
    return {
      month: m,
      shortLabel: shortMonthLabel(m),
      income: b.income,
      expense: b.expense,
      net,
      savingsRatePct,
    };
  });
}

/**
 * Computes key expense intelligence stats for the Insights 2x2 grid.
 */
export function computeExpenseIntelligence(
  ledger: Ledger,
  monthly: readonly Transaction[],
  month: string,
  nowIso: string = today(),
): ExpenseIntelligence {
  const daysInMonth = daysInYm(month);
  const nowMonth = nowIso.slice(0, 7);
  const daysElapsed =
    month === nowMonth
      ? Math.min(daysInMonth, Math.max(1, Number(nowIso.slice(8, 10)) || 1))
      : daysInMonth;
  const daysRemaining =
    month === nowMonth ? Math.max(0, daysInMonth - daysElapsed) : 0;

  let income = 0;
  let expense = 0;
  const merchants = new Map<string, { name: string; total: number; count: number }>();

  for (const tx of monthly) {
    if (tx.type === "income") {
      income += tx.amount;
    } else if (tx.type === "expense") {
      expense += tx.amount;
      const label = tx.payee.trim();
      if (label) {
        const key = label.toLowerCase();
        const prev = merchants.get(key);
        if (prev) {
          prev.total += tx.amount;
          prev.count += 1;
        } else {
          merchants.set(key, { name: label, total: tx.amount, count: 1 });
        }
      }
    }
  }

  let topMerchant: { name: string; total: number; count: number } | null = null;
  for (const entry of merchants.values()) {
    if (!topMerchant || entry.total > topMerchant.total) {
      topMerchant = entry;
    }
  }

  const dailyAverage = Math.round(expense / Math.max(1, daysElapsed));
  const projectedMonthEnd =
    month === nowMonth ? Math.round(dailyAverage * daysInMonth) : expense;

  const recurringFixed = (ledger.recurring ?? [])
    .filter((r) => r.status === "active" && r.type === "expense")
    .reduce((sum, r) => {
      if (r.frequency === "weekly") return sum + Math.round(r.amount * 4.33);
      if (r.frequency === "daily") return sum + r.amount * daysInMonth;
      if (r.frequency === "quarterly") return sum + Math.round(r.amount / 3);
      if (r.frequency === "yearly") return sum + Math.round(r.amount / 12);
      return sum + r.amount;
    }, 0);

  const recurringSharePct =
    expense > 0 ? Math.min(100, Math.round((recurringFixed / expense) * 100)) : 0;
  const savingsRatePct =
    income > 0 ? Math.round(((income - expense) / income) * 100) : 0;

  return {
    dailyAverage,
    projectedMonthEnd,
    daysElapsed,
    daysRemaining,
    topMerchant,
    recurringFixed,
    recurringSharePct,
    savingsRatePct,
  };
}
