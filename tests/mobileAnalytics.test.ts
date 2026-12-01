import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyLedger, type Transaction } from "../src/domain.ts";
import {
  buildDailyCumulativeSeries,
  buildMonthlyCashflowBars,
  computeExpenseIntelligence,
} from "../src/mobile-ui/mobileAnalytics.ts";

const sampleTx: Transaction[] = [
  {
    id: "1",
    type: "income",
    amount: 1800000,
    account_id: "a1",
    to_account_id: null,
    category_id: "c-sal",
    date: "2026-11-01",
    payee: "Salary",
    notes: "",
  },
  {
    id: "2",
    type: "expense",
    amount: 30000,
    account_id: "a1",
    to_account_id: null,
    category_id: "c-food",
    date: "2026-11-02",
    payee: "Spinneys",
    notes: "",
  },
  {
    id: "3",
    type: "expense",
    amount: 50000,
    account_id: "a1",
    to_account_id: null,
    category_id: "c-food",
    date: "2026-11-05",
    payee: "Spinneys",
    notes: "",
  },
  {
    id: "4",
    type: "expense",
    amount: 120000,
    account_id: "a1",
    to_account_id: null,
    category_id: "c-bills",
    date: "2026-10-15",
    payee: "DEWA",
    notes: "",
  },
];

describe("Mobile analytics helpers", () => {
  it("computes cumulative daily spending and budget pace delta", () => {
    const res = buildDailyCumulativeSeries(
      sampleTx,
      "2026-11",
      300000,
      "2026-11-10",
    );
    assert.equal(res.daysInMonth, 30);
    assert.equal(res.cutoffDay, 10);
    assert.equal(res.points.length, 10);
    assert.equal(res.points[0].amount, 0);
    assert.equal(res.points[1].amount, 30000);
    assert.equal(res.points[9].amount, 80000);
    assert.equal(res.paceTargetAtCutoff, 100000);
    assert.equal(res.deltaVsPace, 20000);
  });

  it("computes 6-month cashflow bars ending at target month", () => {
    const bars = buildMonthlyCashflowBars(sampleTx, "2026-11", 6);
    assert.equal(bars.length, 6);
    assert.equal(bars[4].month, "2026-10");
    assert.equal(bars[4].expense, 120000);
    assert.equal(bars[5].month, "2026-11");
    assert.equal(bars[5].income, 1800000);
    assert.equal(bars[5].expense, 80000);
    assert.equal(bars[5].savingsRatePct, 96);
  });

  it("computes expense intelligence metrics including top merchant and forecast", () => {
    const ledger = {
      ...emptyLedger,
      transactions: sampleTx,
      recurring: [
        {
          id: "r1",
          name: "Internet",
          type: "expense" as const,
          amount: 40000,
          amount_type: "fixed" as const,
          account_id: "a1",
          category_id: "c-bills",
          frequency: "monthly" as const,
          start_date: "2026-01-01",
          end_date: null,
          status: "active" as const,
          notes: "",
        },
      ],
    };
    const novOnly = sampleTx.filter((t) => t.date.startsWith("2026-11"));
    const intel = computeExpenseIntelligence(
      ledger,
      novOnly,
      "2026-11",
      "2026-11-10",
    );
    assert.equal(intel.daysElapsed, 10);
    assert.equal(intel.daysRemaining, 20);
    assert.equal(intel.dailyAverage, 8000);
    assert.equal(intel.projectedMonthEnd, 240000);
    assert.deepEqual(intel.topMerchant, {
      name: "Spinneys",
      total: 80000,
      count: 2,
    });
    assert.equal(intel.recurringFixed, 40000);
    assert.equal(intel.recurringSharePct, 50);
  });
});
