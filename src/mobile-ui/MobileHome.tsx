import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Globe2,
  MessageSquareText,
  WifiOff,
} from "lucide-react";
import { budgetReport } from "../budgets";
import type { Session } from "../client";
import {
  accountCurrency,
  balance,
  money,
  reportingCurrency,
  shiftMonth,
  type Ledger,
  type Transaction,
} from "../domain";
import { translateText as uiText } from "../i18n";
import type { SpendingItem } from "../OverviewPage";
import {
  buildDailyCumulativeSeries,
  buildMonthlyCashflowBars,
} from "./mobileAnalytics";
import { formatMonthShort, MobileTxCard } from "./MobileTxRow";
import { UserAvatar } from "../UserAvatar";
import { resolveProfileDisplay, type UserProfile } from "../userProfile";

export function MobileHome({
  ledger,
  session,
  userProfile,
  demo,
  online,
  month,
  net,
  summary,
  monthly,
  spending,
  hidden,
  pendingAlertCount,
  pendingAlertPreview,
  estimatedCount = 0,
  error,
  onToggleHidden,
  onChangeMonth,
  onOpenActivity,
  onOpenInsights,
  onOpenAccounts,
  onOpenProfile,
  onOpenMore,
  onOpenSmsReview,
  onOpenConfirmAmounts,
  onSelectTransaction,
  onExitDemo,
  onRetry,
}: {
  ledger: Ledger;
  session: Session | null;
  userProfile?: UserProfile | null;
  demo: boolean;
  online: boolean;
  month: string;
  net: number;
  summary: { income: number; expense: number };
  monthly: Transaction[];
  spending: SpendingItem[];
  hidden: boolean;
  pendingAlertCount: number;
  pendingAlertPreview: string;
  estimatedCount?: number;
  error: string;
  onToggleHidden: () => void;
  onChangeMonth: (nextMonth: string) => void;
  onOpenActivity: () => void;
  onOpenInsights: () => void;
  onOpenAccounts: () => void;
  onOpenProfile?: () => void;
  onOpenMore: () => void;
  onOpenSmsReview: () => void;
  onOpenConfirmAmounts?: () => void;
  onSelectTransaction: (tx: Transaction) => void;
  onExitDemo: () => void;
  onRetry: () => void;
}) {
  const [heroTab, setHeroTab] = useState<"spend" | "balance">("spend");
  const repCurr = reportingCurrency(ledger);
  const profileDisplay = resolveProfileDisplay({
    profile: userProfile,
    sessionUser: session?.user,
    demo,
    demoLabel: uiText("Demo"),
  });
  const accountsById = useMemo(
    () => new Map(ledger.accounts.map((a) => [a.id, a])),
    [ledger.accounts],
  );
  const categoriesById = useMemo(
    () => new Map(ledger.categories.map((c) => [c.id, c])),
    [ledger.categories],
  );

  const budgets = useMemo(
    () => budgetReport(ledger, month, month),
    [ledger, month],
  );
  const series = useMemo(
    () =>
      buildDailyCumulativeSeries(
        ledger.transactions,
        month,
        budgets.totalBudget,
      ),
    [ledger.transactions, month, budgets.totalBudget],
  );
  const cashflow6m = useMemo(
    () => buildMonthlyCashflowBars(ledger.transactions, month, 6),
    [ledger.transactions, month],
  );

  const netDelta = summary.income - summary.expense;
  const savingsRatePct =
    summary.income > 0
      ? Math.max(-99, Math.min(100, Math.round((netDelta / summary.income) * 100)))
      : 0;

  const recentTx = useMemo(
    () => [...monthly].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
    [monthly],
  );

  const totalSpending = spending.reduce((s, item) => s + item.total, 0);
  const fmt = (minorVal: number, curr = repCurr) =>
    hidden ? "••••••" : money(minorVal, curr);

  const W = 320;
  const H = 84;
  const maxSpendY = Math.max(series.totalSpent, series.budgetTarget, 10000) * 1.12;
  const spendCoords = series.points.map((pt) => {
    const x =
      series.daysInMonth > 1
        ? ((pt.day - 1) / (series.daysInMonth - 1)) * W
        : 0;
    const y = H - (pt.amount / maxSpendY) * (H - 12) - 4;
    return { x, y };
  });
  const spendLinePath = spendCoords
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const lastSpendPt = spendCoords[spendCoords.length - 1] ?? { x: 0, y: H - 4 };
  const spendAreaPath =
    spendCoords.length > 0
      ? `${spendLinePath} L ${lastSpendPt.x.toFixed(1)} ${H} L ${spendCoords[0].x.toFixed(1)} ${H} Z`
      : "";
  const budgetEndY =
    series.budgetTarget > 0
      ? H - (series.budgetTarget / maxSpendY) * (H - 12) - 4
      : null;

  const balanceSeries = useMemo(() => {
    const pts: number[] = [];
    let running = net;
    for (let i = cashflow6m.length - 1; i >= 0; i--) {
      pts.unshift(running);
      running -= cashflow6m[i].net;
    }
    return pts;
  }, [cashflow6m, net]);

  const minBal = Math.min(...balanceSeries, 0);
  const maxBal = Math.max(...balanceSeries, 10000);
  const balRange = Math.max(maxBal - minBal, 1000);
  const balCoords = balanceSeries.map((val, idx) => {
    const x =
      balanceSeries.length > 1 ? (idx / (balanceSeries.length - 1)) * W : 0;
    const y = H - ((val - minBal) / balRange) * (H - 16) - 8;
    return { x, y };
  });
  const balLinePath = balCoords
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const lastBalPt = balCoords[balCoords.length - 1] ?? { x: W, y: H / 2 };
  const balAreaPath =
    balCoords.length > 0
      ? `${balLinePath} L ${lastBalPt.x.toFixed(1)} ${H} L 0 ${H} Z`
      : "";

  const isOverPace = series.budgetTarget > 0 && series.deltaVsPace < 0;

  return (
    <div className="m-page">
      {/* Top Welcome Greeting + Utility Actions */}
      <div className="m-topbar">
        <button
          type="button"
          className="m-welcome-wrap"
          onClick={onOpenProfile ?? onOpenMore}
          aria-label={uiText("Profile")}
        >
          <UserAvatar
            avatarUrl={profileDisplay.avatarUrl}
            initials={profileDisplay.initials}
            accent={profileDisplay.accent}
            size={38}
            alt={profileDisplay.displayName}
            className="m-avatar"
          />
          <div style={{ minWidth: 0 }}>
            <div className="m-welcome-sub">{uiText("Welcome back")}</div>
            <div className="m-welcome-name">{profileDisplay.firstName}</div>
          </div>
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="m-icon-circle"
            aria-label={hidden ? uiText("Show balances") : uiText("Hide balances")}
            onClick={onToggleHidden}
          >
            {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
          <button
            type="button"
            className={`m-pill-btn ${pendingAlertCount > 0 ? "is-warn" : ""}`}
            onClick={onOpenSmsReview}
          >
            <MessageSquareText size={13} />
            <span>
              {pendingAlertCount > 0 ? `${pendingAlertCount} SMS` : "SMS"}
            </span>
          </button>
        </div>
      </div>

      {/* Month Pill Row + Compact Demo Pill */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div className="m-month-pill" role="group" aria-label={uiText("Month")}>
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

        {demo && (
          <button type="button" className="m-pill-btn is-soft" onClick={onExitDemo}>
            {uiText("Demo · Sign in")}
          </button>
        )}
      </div>

      {!online && !demo && (
        <div className="m-alert-box is-error" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <WifiOff size={14} />
          <span>{uiText("Offline — viewing cached ledger")}</span>
        </div>
      )}

      {error && (
        <div
          className="m-alert-box is-error"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
        >
          <span>{error}</span>
          <button type="button" className="m-link-btn" style={{ color: "inherit" }} onClick={onRetry}>
            {uiText("Retry")}
          </button>
        </div>
      )}

      {/* Arc-Style Hero Card with Live Spending Pace / Balance Curve */}
      <section className="m-card m-arc-hero" aria-label={uiText("Spending and balance overview")}>
        <div className="m-arc-hero-head" style={{ alignItems: "center" }}>
          <div className="m-arc-hero-eyebrow" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {heroTab === "spend"
              ? `${uiText("Spent in")} ${formatMonthShort(month).split(" ")[0]} (${repCurr})`
              : `${uiText("Net Balance")} (${repCurr})`}
          </div>

          <div className="m-seg-pill" role="tablist" style={{ flexShrink: 0 }}>
            <button
              type="button"
              role="tab"
              aria-selected={heroTab === "spend"}
              className={heroTab === "spend" ? "is-active" : ""}
              onClick={() => setHeroTab("spend")}
            >
              {uiText("Spend")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={heroTab === "balance"}
              className={heroTab === "balance" ? "is-active" : ""}
              onClick={() => setHeroTab("balance")}
            >
              {uiText("Balance")}
            </button>
          </div>
        </div>

        <div key={heroTab} className="m-view-stage" style={{ marginTop: 2 }}>
          <div className="m-arc-hero-amt m-num">
            {heroTab === "spend" ? fmt(summary.expense) : fmt(net)}
          </div>
          <div
            className={`m-arc-hero-delta m-num ${
              heroTab === "spend" && isOverPace
                ? "is-over"
                : heroTab === "balance" && netDelta < 0
                  ? "is-over"
                  : ""
            }`}
          >
            {heroTab === "spend" ? (
              series.budgetTarget > 0 ? (
                isOverPace ? (
                  `${fmt(Math.abs(series.deltaVsPace))} ${uiText("over budget pace")}`
                ) : (
                  `${fmt(series.deltaVsPace)} ${uiText("under budget pace")}`
                )
              ) : (
                `${ledger.accounts.length} ${ledger.accounts.length === 1 ? uiText("account") : uiText("accounts")}`
              )
            ) : (
              `${netDelta >= 0 ? "+" : "−"}${fmt(Math.abs(netDelta))} ${uiText("this month")}`
            )}
          </div>
        </div>

        <div key={`${heroTab}-${month}`} className="m-arc-graph-wrap m-chart-reveal">
          <svg
            viewBox={`0 0 ${W} ${H + 14}`}
            style={{ width: "100%", height: 92, display: "block", overflow: "visible" }}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="mHeroGradSpend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--m-accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--m-accent)" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="mHeroGradBal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </linearGradient>
            </defs>

            <line x1="0" y1="18" x2={W} y2="18" stroke="var(--m-grid-line)" strokeWidth="1" />
            <line x1="0" y1="50" x2={W} y2="50" stroke="var(--m-grid-line)" strokeWidth="1" />
            <line x1="0" y1={H} x2={W} y2={H} stroke="var(--m-grid-line)" strokeWidth="1" />

            {heroTab === "spend" ? (
              <>
                {budgetEndY !== null && (
                  <>
                    <line
                      x1="0"
                      y1={H - 4}
                      x2={W}
                      y2={budgetEndY}
                      stroke="var(--m-muted)"
                      strokeWidth="1.2"
                      strokeDasharray="4 4"
                      opacity="0.55"
                    />
                    <text
                      x={W}
                      y={Math.max(10, budgetEndY - 4)}
                      textAnchor="end"
                      fill="var(--m-muted)"
                      fontSize="9.5"
                      fontWeight="600"
                    >
                      {uiText("Budget")} {hidden ? "••" : money(series.budgetTarget, repCurr)}
                    </text>
                  </>
                )}
                {spendAreaPath && (
                  <path d={spendAreaPath} fill="url(#mHeroGradSpend)" />
                )}
                {spendLinePath && (
                  <path
                    d={spendLinePath}
                    fill="none"
                    stroke={isOverPace ? "var(--m-exp)" : "var(--m-accent)"}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                <circle
                  cx={lastSpendPt.x}
                  cy={lastSpendPt.y}
                  r="4.2"
                  fill={isOverPace ? "var(--m-exp)" : "var(--m-accent)"}
                  stroke="var(--m-surface)"
                  strokeWidth="2"
                />
                <text x="0" y={H + 12} fill="var(--m-muted)" fontSize="9.5">
                  1
                </text>
                <text x={W / 2} y={H + 12} textAnchor="middle" fill="var(--m-muted)" fontSize="9.5">
                  15
                </text>
                <text x={W} y={H + 12} textAnchor="end" fill="var(--m-muted)" fontSize="9.5">
                  {series.daysInMonth}
                </text>
              </>
            ) : (
              <>
                {balAreaPath && <path d={balAreaPath} fill="url(#mHeroGradBal)" />}
                {balLinePath && (
                  <path
                    d={balLinePath}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                <circle
                  cx={lastBalPt.x}
                  cy={lastBalPt.y}
                  r="4.2"
                  fill="#38bdf8"
                  stroke="var(--m-surface)"
                  strokeWidth="2"
                />
                <text x="0" y={H + 12} fill="var(--m-muted)" fontSize="9.5">
                  {cashflow6m[0]?.shortLabel}
                </text>
                <text x={W / 2} y={H + 12} textAnchor="middle" fill="var(--m-muted)" fontSize="9.5">
                  {cashflow6m[2]?.shortLabel}
                </text>
                <text x={W} y={H + 12} textAnchor="end" fill="#38bdf8" fontSize="9.5" fontWeight="700">
                  {cashflow6m[cashflow6m.length - 1]?.shortLabel}
                </text>
              </>
            )}
          </svg>
        </div>

        <div className="m-cashflow-strip">
          <div>
            <div className="m-cf-label">{uiText("Income")}</div>
            <div className="m-cf-val m-num" style={{ color: "var(--m-accent)" }}>
              {hidden ? "••••" : `+${money(summary.income, repCurr)}`}
            </div>
          </div>
          <div>
            <div className="m-cf-label">{uiText("Spent")}</div>
            <div className="m-cf-val m-num" style={{ color: "var(--m-exp)" }}>
              {hidden ? "••••" : `−${money(summary.expense, repCurr)}`}
            </div>
          </div>
          <div style={{ textAlign: "end" }}>
            <div className="m-cf-label">{uiText("Saved")}</div>
            <div className="m-cf-val m-num">
              {summary.income > 0 ? `${savingsRatePct}%` : "—"}
            </div>
          </div>
        </div>
      </section>

      {/* Confirm Estimated FX Amounts Strip */}
      {estimatedCount > 0 && onOpenConfirmAmounts && (
        <button
          type="button"
          className="m-sms-strip"
          style={{ background: "var(--m-trf-soft)", borderColor: "rgba(124, 152, 255, 0.24)" }}
          onClick={onOpenConfirmAmounts}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <div className="m-sms-strip-icon" style={{ color: "var(--m-trf)" }} aria-hidden>
              <Globe2 size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--m-text)" }}>
                {estimatedCount === 1
                  ? uiText("1 foreign amount to confirm")
                  : `${estimatedCount} ${uiText("foreign amounts to confirm")}`}
              </div>
              <div style={{ fontSize: 11, color: "var(--m-text-2)" }}>
                {uiText("Tap to enter real charged amount")}
              </div>
            </div>
          </div>
          <span style={{ fontSize: 12, fontWeight: 800, color: "var(--m-trf)", flexShrink: 0 }}>
            {uiText("Confirm")} →
          </span>
        </button>
      )}

      {/* Actionable 1-line SMS Review Strip */}
      {pendingAlertCount > 0 && (
        <button type="button" className="m-sms-strip" onClick={onOpenSmsReview}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <div className="m-sms-strip-icon" aria-hidden>
              <MessageSquareText size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--m-text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {pendingAlertCount} {uiText("bank SMS ready to review")}
              </div>
              {pendingAlertPreview && (
                <div style={{ fontSize: 11, color: "var(--m-text-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {pendingAlertPreview}
                </div>
              )}
            </div>
          </div>
          <span style={{ fontSize: 12, fontWeight: 800, color: "var(--m-warn)", flexShrink: 0 }}>
            {uiText("Review")} →
          </span>
        </button>
      )}

      {/* Top Categories Segmented Bar */}
      {totalSpending > 0 && (
        <button
          type="button"
          className="m-card"
          style={{ width: "100%", textAlign: "start", padding: 14, display: "flex", flexDirection: "column", gap: 10 }}
          onClick={onOpenInsights}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12.5, fontWeight: 800 }}>
              {uiText("Top Categories")}
            </span>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--m-accent)" }}>
              {uiText("All graphs")} →
            </span>
          </div>
          <div className="m-seg-bar">
            {spending.slice(0, 5).map((item) => (
              <div
                key={item.id}
                style={{
                  width: `${Math.max(4, (item.total / totalSpending) * 100)}%`,
                  background: item.color || "var(--m-accent)",
                }}
              />
            ))}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: 8,
              fontSize: 11,
            }}
          >
            {spending.slice(0, 3).map((item) => (
              <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 999,
                    background: item.color || "var(--m-accent)",
                    flexShrink: 0,
                  }}
                />
                <span style={{ color: "var(--m-text-2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {item.name}
                </span>
              </div>
            ))}
          </div>
        </button>
      )}

      {/* Swipeable Compact Accounts Row */}
      {ledger.accounts.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="m-section-head">
            <span className="m-section-title">{uiText("Accounts")}</span>
            <button type="button" className="m-link-btn" onClick={onOpenAccounts}>
              {uiText("Manage")}
            </button>
          </div>
          <div className="m-hscroll">
            {ledger.accounts.map((acc) => {
              const bal = balance(acc, ledger.transactions);
              const accCurr = accountCurrency(acc);
              return (
                <button
                  key={acc.id}
                  type="button"
                  className="m-card m-mini-acc-card"
                  onClick={onOpenAccounts}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: acc.color || "var(--m-accent)",
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--m-text-2)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {acc.name}
                    </span>
                  </div>
                  <div className="m-num" style={{ fontSize: 14, fontWeight: 800 }}>
                    {fmt(bal, accCurr)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Activity */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="m-section-head">
          <span className="m-section-title">{uiText("Recent Activity")}</span>
          <button type="button" className="m-link-btn" onClick={onOpenActivity}>
            {uiText("See all")}
          </button>
        </div>

        {recentTx.length === 0 ? (
          <div className="m-empty">
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--m-text)" }}>
              {uiText("No activity this month yet")}
            </div>
            <div style={{ fontSize: 12 }}>
              {uiText("Tap the + button to log an expense or income.")}
            </div>
          </div>
        ) : (
          <div className="m-list-card">
            {recentTx.map((tx) => (
              <MobileTxCard
                key={tx.id}
                tx={tx}
                category={
                  tx.category_id ? categoriesById.get(tx.category_id) : undefined
                }
                account={accountsById.get(tx.account_id)}
                toAccount={
                  tx.to_account_id
                    ? accountsById.get(tx.to_account_id)
                    : undefined
                }
                hidden={hidden}
                onSelect={onSelectTransaction}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
