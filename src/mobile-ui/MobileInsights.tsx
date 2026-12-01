import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  budgetForMonth,
  budgetReport,
  unbudgetedCategories,
} from "../budgets";
import {
  money,
  reportingCurrency,
  shiftMonth,
  type Budget,
  type Ledger,
  type Transaction,
} from "../domain";
import { translateText as uiText } from "../i18n";
import type { SpendingItem } from "../OverviewPage";
import { hexAlpha } from "./isMobileApkMode";
import {
  buildMonthlyCashflowBars,
  computeExpenseIntelligence,
} from "./mobileAnalytics";
import { formatMonthShort } from "./MobileTxRow";

export function MobileInsights({
  ledger,
  monthly,
  spending,
  month,
  hidden,
  initialSubTab = "analytics",
  onChangeMonth,
  onAddBudget,
  onEditBudget,
}: {
  ledger: Ledger;
  monthly: Transaction[];
  spending: SpendingItem[];
  month: string;
  hidden: boolean;
  initialSubTab?: "analytics" | "budgets";
  onChangeMonth: (next: string) => void;
  onAddBudget: (categoryId?: string) => void;
  onEditBudget: (budget: Budget) => void;
}) {
  const repCurr = reportingCurrency(ledger);
  const [subTab, setSubTab] = useState<"analytics" | "budgets">(initialSubTab);
  const [selectedSliceId, setSelectedSliceId] = useState<string>("");
  const [selectedBarIdx, setSelectedBarIdx] = useState<number>(5);

  const totalSpent = useMemo(
    () => spending.reduce((sum, item) => sum + item.total, 0),
    [spending],
  );
  const topSpending = spending.slice(0, 6);
  const activeSlice =
    topSpending.find((item) => item.id === selectedSliceId) ?? topSpending[0];

  const bars = useMemo(
    () => buildMonthlyCashflowBars(ledger.transactions, month, 6),
    [ledger.transactions, month],
  );
  const maxBarVal = useMemo(
    () => Math.max(10000, ...bars.flatMap((b) => [b.income, b.expense])),
    [bars],
  );
  const activeBar = bars[selectedBarIdx] ?? bars[bars.length - 1];

  const intel = useMemo(
    () => computeExpenseIntelligence(ledger, monthly, month),
    [ledger, monthly, month],
  );

  const report = useMemo(
    () => budgetReport(ledger, month, month),
    [ledger, month],
  );
  const unbudgeted = useMemo(
    () => unbudgetedCategories(ledger, month),
    [ledger, month],
  );

  const fmt = (minorVal: number) =>
    hidden ? "••••••" : money(minorVal, repCurr);

  // Build SVG Donut arcs
  const r = 46;
  const cx = 61;
  const cy = 61;
  const circ = 2 * Math.PI * r;
  let runningOffset = 0;

  const totalBudgetPct =
    report.totalBudget > 0
      ? Math.round((report.totalActual / report.totalBudget) * 100)
      : 0;
  const budgetRemaining = report.totalBudget - report.totalActual;

  return (
    <div className="m-page">
      {/* Header + Graphs / Budgets Segmented Switch */}
      <div className="m-page-head">
        <h1 className="m-page-title">{uiText("Insights")}</h1>
        <div className="m-seg-pill" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "analytics"}
            className={subTab === "analytics" ? "is-active" : ""}
            onClick={() => setSubTab("analytics")}
          >
            {uiText("Graphs")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "budgets"}
            className={subTab === "budgets" ? "is-active" : ""}
            onClick={() => setSubTab("budgets")}
          >
            {uiText("Budgets")}
          </button>
        </div>
      </div>

      {/* Month Switcher + Add Budget when on Budgets tab */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div className="m-month-pill">
          <button
            type="button"
            aria-label={uiText("Previous month")}
            onClick={() => onChangeMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={14} className="rtl-flip" />
          </button>
          <span className="m-num">{formatMonthShort(month)}</span>
          <button
            type="button"
            aria-label={uiText("Next month")}
            onClick={() => onChangeMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={14} className="rtl-flip" />
          </button>
        </div>

        {subTab === "budgets" && (
          <button
            type="button"
            className="m-pill-btn is-brand"
            onClick={() => onAddBudget()}
          >
            <Plus size={14} /> {uiText("Add Budget")}
          </button>
        )}
      </div>

      <div key={subTab} className="m-subtab-stage">
      {subTab === "analytics" ? (
        <>
          {/* Card 1: Interactive Category Donut Chart */}
          <section className="m-card" style={{ padding: 15, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 13, fontWeight: 800 }}>
                {uiText("Spending by Category")}
              </span>
              <span className="m-num" style={{ fontSize: 11.5, fontWeight: 700, color: "var(--m-muted)" }}>
                {fmt(totalSpent)}
              </span>
            </div>

            {topSpending.length === 0 || totalSpent === 0 ? (
              <div style={{ padding: "18px 0", textAlign: "center", fontSize: 12.5, color: "var(--m-muted)" }}>
                {uiText("No expense data for this month yet.")}
              </div>
            ) : (
              <div className="m-donut-layout">
                <div className="m-donut-wrap">
                  <svg viewBox="0 0 122 122" style={{ width: "100%", height: "100%" }}>
                    {topSpending.map((item) => {
                      const len = (item.total / totalSpent) * circ;
                      const isSel = activeSlice?.id === item.id;
                      const el = (
                        <circle
                          key={item.id}
                          cx={cx}
                          cy={cy}
                          r={r}
                          fill="none"
                          stroke={item.color || "var(--m-accent)"}
                          strokeWidth={isSel ? 15 : 11}
                          strokeDasharray={`${Math.max(2, len - 3)} ${circ}`}
                          strokeDashoffset={-runningOffset}
                          transform={`rotate(-90 ${cx} ${cy})`}
                          style={{ cursor: "pointer", transition: "stroke-width 0.16s ease" }}
                          onClick={() => setSelectedSliceId(item.id)}
                        />
                      );
                      runningOffset += len;
                      return el;
                    })}
                  </svg>
                  {activeSlice && (
                    <div className="m-donut-center">
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: "var(--m-muted)",
                          maxWidth: 80,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {activeSlice.name}
                      </span>
                      <span className="m-num" style={{ fontSize: 15, fontWeight: 800 }}>
                        {Math.round((activeSlice.total / totalSpent) * 100)}%
                      </span>
                      <span className="m-num" style={{ fontSize: 10, color: "var(--m-text-2)" }}>
                        {hidden ? "••" : money(activeSlice.total, repCurr)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="m-donut-legend">
                  {topSpending.slice(0, 5).map((item) => {
                    const active = activeSlice?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`m-legend-row ${active ? "is-active" : ""}`}
                        onClick={() => setSelectedSliceId(item.id)}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 999,
                              background: item.color || "var(--m-accent)",
                              flexShrink: 0,
                            }}
                          />
                          <span
                            style={{
                              fontWeight: active ? 800 : 600,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {item.name}
                          </span>
                        </span>
                        <span className="m-num" style={{ fontWeight: 800, flexShrink: 0 }}>
                          {hidden ? "••" : money(item.total, repCurr)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Card 2: 6-Month Cashflow Bar Chart */}
          <section className="m-card" style={{ padding: 15, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800 }}>
                  {uiText("6-Month Cashflow")}
                </div>
                {activeBar && (
                  <div className="m-num" style={{ fontSize: 11.5, color: "var(--m-text-2)", marginTop: 2 }}>
                    {activeBar.shortLabel}:{" "}
                    <strong style={{ color: "var(--m-accent)" }}>
                      {hidden ? "••" : `+${money(activeBar.income, repCurr)}`}
                    </strong>{" "}
                    ·{" "}
                    <strong style={{ color: "var(--m-exp)" }}>
                      {hidden ? "••" : `−${money(activeBar.expense, repCurr)}`}
                    </strong>
                  </div>
                )}
              </div>
              {activeBar && activeBar.income > 0 && (
                <span className="m-mini-tag m-num">
                  {activeBar.savingsRatePct}% {uiText("saved")}
                </span>
              )}
            </div>

            <div className="m-bars-grid" role="group" aria-label={uiText("Monthly cashflow bars")}>
              {bars.map((bar, idx) => {
                const active = idx === selectedBarIdx;
                const incH = Math.max(3, Math.round((bar.income / maxBarVal) * 74));
                const expH = Math.max(3, Math.round((bar.expense / maxBarVal) * 74));
                return (
                  <button
                    key={bar.month}
                    type="button"
                    className={`m-bar-col ${active ? "is-active" : ""}`}
                    onClick={() => setSelectedBarIdx(idx)}
                  >
                    <div className="m-bar-pair">
                      <div
                        className="m-bar-stick"
                        style={{
                          height: bar.income > 0 ? incH : 3,
                          background: "var(--m-accent)",
                          opacity: active ? 1 : 0.45,
                        }}
                      />
                      <div
                        className="m-bar-stick"
                        style={{
                          height: bar.expense > 0 ? expH : 3,
                          background: "var(--m-exp)",
                          opacity: active ? 1 : 0.45,
                        }}
                      />
                    </div>
                    <span style={{ fontSize: 10.5, fontWeight: active ? 800 : 600 }}>
                      {bar.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Card 3: 2x2 Expense Intelligence Grid */}
          <div className="m-intel-grid">
            <div className="m-card m-intel-card">
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--m-muted)" }}>
                {uiText("Daily Average")}
              </span>
              <span className="m-num" style={{ fontSize: 16, fontWeight: 800 }}>
                {fmt(intel.dailyAverage)}
              </span>
              <span style={{ fontSize: 11, color: "var(--m-text-2)" }}>
                {intel.daysElapsed} {uiText("days elapsed")}
              </span>
            </div>

            <div className="m-card m-intel-card">
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--m-muted)" }}>
                {uiText("Month-End Forecast")}
              </span>
              <span className="m-num" style={{ fontSize: 16, fontWeight: 800 }}>
                {fmt(intel.projectedMonthEnd)}
              </span>
              <span style={{ fontSize: 11, color: "var(--m-text-2)" }}>
                {intel.daysRemaining > 0
                  ? `${intel.daysRemaining} ${uiText("days left")}`
                  : uiText("Month complete")}
              </span>
            </div>

            <div className="m-card m-intel-card">
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--m-muted)" }}>
                {uiText("Top Merchant")}
              </span>
              <span
                style={{
                  fontSize: 14.5,
                  fontWeight: 800,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {intel.topMerchant ? intel.topMerchant.name : "—"}
              </span>
              <span className="m-num" style={{ fontSize: 11, color: "var(--m-text-2)" }}>
                {intel.topMerchant
                  ? `${fmt(intel.topMerchant.total)} · ${intel.topMerchant.count}×`
                  : uiText("No expenses")}
              </span>
            </div>

            <div className="m-card m-intel-card">
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--m-muted)" }}>
                {uiText("Recurring Fixed")}
              </span>
              <span className="m-num" style={{ fontSize: 16, fontWeight: 800 }}>
                {fmt(intel.recurringFixed)}
              </span>
              <span style={{ fontSize: 11, color: "var(--m-text-2)" }}>
                {intel.recurringFixed > 0
                  ? `${intel.recurringSharePct}% ${uiText("of spending")}`
                  : uiText("No active bills")}
              </span>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Budgets Sub-View */}
          <section className="m-card" style={{ padding: 15, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 8 }}>
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--m-muted)" }}>
                  {uiText("Budgeted Spend")}
                </div>
                <div className="m-num" style={{ fontSize: 24, fontWeight: 800, marginTop: 2 }}>
                  {fmt(report.totalActual)}
                </div>
              </div>
              <div style={{ textAlign: "end" }}>
                <div
                  className="m-num"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 800,
                    color:
                      totalBudgetPct > 100
                        ? "var(--m-exp)"
                        : totalBudgetPct >= 80
                          ? "var(--m-warn)"
                          : "var(--m-accent)",
                  }}
                >
                  {totalBudgetPct}% {uiText("of")} {fmt(report.totalBudget)}
                </div>
                <div className="m-num" style={{ fontSize: 11, color: "var(--m-muted)" }}>
                  {budgetRemaining >= 0
                    ? `${fmt(budgetRemaining)} ${uiText("left")}`
                    : `${fmt(Math.abs(budgetRemaining))} ${uiText("over")}`}
                </div>
              </div>
            </div>
            <div className="m-bar-track" style={{ height: 8 }}>
              <div
                className="m-bar-fill"
                style={{
                  width: `${Math.min(100, totalBudgetPct)}%`,
                  background:
                    totalBudgetPct > 100
                      ? "var(--m-exp)"
                      : totalBudgetPct >= 80
                        ? "var(--m-warn)"
                        : "var(--m-accent)",
                }}
              />
            </div>
          </section>

          {report.rows.length === 0 ? (
            <div className="m-empty">
              <div style={{ fontSize: 14, fontWeight: 800, color: "var(--m-text)" }}>
                {uiText("No budgets set for this month")}
              </div>
              <button
                type="button"
                className="m-pill-btn is-brand"
                onClick={() => onAddBudget()}
              >
                <Plus size={14} /> {uiText("Create first budget")}
              </button>
            </div>
          ) : (
            <div className="m-list-card">
              {report.rows.map((row) => {
                const pct =
                  row.budget > 0
                    ? Math.round((row.actual / row.budget) * 100)
                    : row.actual > 0
                      ? 100
                      : 0;
                const over = row.status === "over";
                const near = row.status === "near";
                const budgetRec = budgetForMonth(
                  ledger.budgets ?? [],
                  row.category.id,
                  month,
                );
                return (
                  <button
                    key={row.category.id}
                    type="button"
                    className="m-tx-row"
                    style={{ flexDirection: "column", alignItems: "stretch", gap: 8, padding: "13px 15px" }}
                    onClick={() => {
                      if (budgetRec) onEditBudget(budgetRec);
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                        <span
                          className="m-cat-badge"
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 10,
                            fontSize: 14,
                            background: hexAlpha(row.category.color, 0.14),
                          }}
                        >
                          {row.category.emoji || row.category.name.charAt(0).toUpperCase()}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {row.category.name}
                          </div>
                          <div className="m-num" style={{ fontSize: 11, color: "var(--m-muted)" }}>
                            {fmt(row.actual)} / {fmt(row.budget)}
                          </div>
                        </div>
                      </div>
                      <span
                        className="m-num"
                        style={{
                          fontSize: 12.5,
                          fontWeight: 800,
                          color: over ? "var(--m-exp)" : "var(--m-text)",
                          flexShrink: 0,
                        }}
                      >
                        {over
                          ? `${fmt(Math.abs(row.remaining))} ${uiText("over")}`
                          : `${fmt(row.remaining)} ${uiText("left")}`}
                      </span>
                    </div>
                    <div className="m-bar-track" style={{ height: 6 }}>
                      <div
                        className="m-bar-fill"
                        style={{
                          width: `${Math.min(100, pct)}%`,
                          background: over
                            ? "var(--m-exp)"
                            : near
                              ? "var(--m-warn)"
                              : row.category.color || "var(--m-accent)",
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {unbudgeted.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="m-section-head">
                <span className="m-section-title">{uiText("Unbudgeted spending")}</span>
              </div>
              <div className="m-list-card">
                {unbudgeted.slice(0, 4).map(({ category, actual }) => (
                  <div key={category.id} className="m-tx-row" style={{ justifyContent: "space-between" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>{category.name}</div>
                      <div className="m-num" style={{ fontSize: 11, color: "var(--m-muted)" }}>
                        {fmt(actual)} {uiText("spent")}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="m-pill-btn is-soft"
                      onClick={() => onAddBudget(category.id)}
                    >
                      + {uiText("Budget")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );
}
