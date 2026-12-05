import { useMemo } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Globe2,
  Inbox,
  Plus,
  Tags,
  Wallet,
} from "lucide-react";
import {
  accountCurrency,
  balance,
  reportingCurrency,
  type Account,
  type Ledger,
  type SavingsGoal,
  type Transaction,
} from "./domain";
import { ACCOUNT_TYPES, type EditorModalState } from "./EditorModal";
import { DashboardGoals } from "./GoalsView";
import { DashboardNetWorth } from "./NetWorthView";
import { DashboardRecurring, type RecurringTab } from "./RecurringView";
import { Empty, TransactionList } from "./TransactionList";
import { DEFAULT_CURRENCY } from "./currency";
import { accountCurrencyMap, convertTransactionToReporting } from "./multiCurrency";
import { useLocale } from "./i18n";

export interface SpendingItem {
  id: string;
  name: string;
  description: string;
  color: string;
  total: number;
}

export function OverviewPage({
  ledger,
  net,
  summary,
  rangeLabel,
  hidden,
  setHidden,
  concealed,
  spending,
  monthly,
  month,
  busy,
  estimatedCount = 0,
  webInboxCount = 0,
  onOpenConfirmAmounts,
  onNavigate,
  onSelectAccount,
  onOpenModal,
  onOpenRecurring,
  onConfirmOccurrence,
  onAddGoal,
  onContributeGoal,
}: {
  ledger: Ledger;
  net: number;
  summary: { income: number; expense: number; estimatedCount?: number };
  rangeLabel: string;
  hidden: boolean;
  setHidden: (v: boolean) => void;
  concealed: (v: number, currency?: string) => string;
  spending: SpendingItem[];
  monthly: Transaction[];
  month: string;
  busy: boolean;
  estimatedCount?: number;
  webInboxCount?: number;
  onOpenConfirmAmounts?: (txId?: string) => void;
  onNavigate: (
    page:
      | "Overview"
      | "Transactions"
      | "Accounts"
      | "Reports"
      | "Inbox"
      | "Recurring"
      | "Goals"
      | "Net Worth",
  ) => void;
  onSelectAccount: (accountId: string) => void;
  onOpenModal: (modal: EditorModalState) => void;
  onOpenRecurring: (
    tab?: RecurringTab,
    filter?: "all" | "active" | "overdue" | "paused",
  ) => void;
  onConfirmOccurrence: (
    schedule: NonNullable<Ledger["recurring"]>[number],
    occurrenceDate: string,
  ) => void;
  onAddGoal: () => void;
  onContributeGoal: (goal: SavingsGoal) => void;
}) {
  const donutGradient = useMemo(() => {
    if (summary.expense <= 0 || !spending.length) return "";
    let acc = 0;
    const stops = spending.map((c) => {
      const startPct = (acc / summary.expense) * 100;
      acc += c.total;
      const endPct = (acc / summary.expense) * 100;
      return `${c.color} ${startPct}% ${endPct}%`;
    });
    return `conic-gradient(${stops.join(",")})`;
  }, [spending, summary.expense]);

  const recentItems = useMemo(
    () =>
      monthly
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5),
    [monthly],
  );

  const { t, locale } = useLocale();
  const repCurr = reportingCurrency(ledger);
  const periodEstCount = summary.estimatedCount ?? 0;

  // Use the same reporting conversion as the totals. Hiding amounts also
  // removes the graph rather than exposing a relative spending history.
  const trend = useMemo(() => {
    if (hidden || summary.expense <= 0) return null;
    const accounts = accountCurrencyMap(ledger.accounts);
    const byDay = new Map<number, number>();
    for (const tx of monthly) {
      if (tx.type !== "expense") continue;
      const day = Date.parse(`${tx.date.slice(0, 10)}T00:00:00Z`);
      if (!Number.isFinite(day)) continue;
      const from = accounts.get(tx.account_id);
      const { amount } = convertTransactionToReporting(tx, from ?? DEFAULT_CURRENCY, repCurr);
      byDay.set(day, (byDay.get(day) ?? 0) + amount);
    }
    const sorted = [...byDay.entries()].sort(([a], [b]) => a - b);
    if (sorted.length < 2) return null;
    const first = sorted[0][0];
    const span = sorted[sorted.length - 1][0] - first;
    let running = 0;
    const dayLabel = new Intl.DateTimeFormat(locale === "en" ? "en-AE" : "ar-AE", { day: "numeric", month: "short", timeZone: "UTC" });
    return {
      line: sorted.map(([date, amount]) => {
        running += amount;
        const x = 4 + ((date - first) / span) * 532;
        const y = 90 - Math.min(1, Math.max(0, running / summary.expense)) * 77;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      }).join(" "),
      first: dayLabel.format(first),
      last: dayLabel.format(sorted[sorted.length - 1][0]),
    };
  }, [hidden, ledger.accounts, monthly, repCurr, summary, locale]);

  return (
    <>
      {estimatedCount > 0 && onOpenConfirmAmounts && (
        <div
          className="notice"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "16px",
            flexWrap: "wrap",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Globe2 size={16} />
            <span>
              {estimatedCount === 1
                ? "1 foreign-currency transaction is using an estimated exchange rate."
                : `${estimatedCount} foreign-currency transactions are using estimated exchange rates.`}
            </span>
          </span>
          <button
            type="button"
            className="primary compact-btn"
            onClick={() => onOpenConfirmAmounts()}
          >
            {t("fx.confirmAmounts")} ({estimatedCount})
          </button>
        </div>
      )}
      <div className="web-home-first">
        <section className="web-spending-card" aria-labelledby="web-spending-title">
          <div>
            <h2 id="web-spending-title">{t("web.totalSpent")}</h2>
            <strong className="web-spent-amount"><bdi>{concealed(summary.expense, repCurr)}</bdi></strong>
            <p>{rangeLabel}</p>
          </div>
          {trend && (
            <figure className="web-trend">
              <svg viewBox="0 0 540 95" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 15H540 M0 51H540 M0 90H540" />
                <polyline points={trend.line} />
              </svg>
              <figcaption>
                <span>{trend.first}</span>
                <span>{t("web.spendingTrend")}</span>
                <span>{trend.last}</span>
              </figcaption>
            </figure>
          )}
        </section>
        <section className="web-review-card" aria-labelledby="web-review-title">
          <div className="web-review-heading">
            <Inbox size={19} aria-hidden />
            <h2 id="web-review-title">{t("web.reviewQueue")}</h2>
          </div>
          <p>{webInboxCount > 0 ? t("web.reviewBody") : t("web.noReview")}</p>
          <button type="button" className="secondary" onClick={() => onNavigate("Inbox")}>
            {webInboxCount > 0 ? t("web.reviewCount", { count: webInboxCount }) : t("nav.Inbox")}
            <ArrowRight size={15} aria-hidden className="rtl-flip" />
          </button>
        </section>
      </div>
      <section className="stats">
        <article className="stat net">
          <div className="stat-label">
            {t("overview.totalNetBalance")} ({repCurr}){" "}
            <button
              className="icon-button"
              aria-label={
                hidden ? t("overview.showBalances") : t("overview.hideBalances")
              }
              onClick={() => setHidden(!hidden)}
            >
              {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <h2>{concealed(net, repCurr)}</h2>
          <small>
            {t("overview.acrossAccounts", { count: ledger.accounts.length })}{" "}
            <span>{t("overview.includingCredit")}</span>
          </small>
        </article>
        <article className="stat">
          <div className="stat-label">
            {t("overview.income")}{" "}
            <span className="round-icon green">
              <ArrowDownLeft size={19} />
            </span>
          </div>
          <h2>{concealed(summary.income, repCurr)}</h2>
          <small>
            {t("overview.moneyComingIn")}{" "}
            <span className="green-text">{rangeLabel}</span>
          </small>
        </article>
        <article className="stat">
          <div className="stat-label">
            {t("overview.expenses")}{" "}
            <span className="round-icon terracotta">
              <ArrowUpRight size={19} />
            </span>
          </div>
          <h2>{concealed(summary.expense, repCurr)}</h2>
          <small>
            {t("overview.moneyGoingOut")} <span>{rangeLabel}</span>
            {periodEstCount > 0 && (
              <>
                {" · "}
                <span title="Includes estimated FX conversions">
                  ≈{" "}
                  {periodEstCount === 1
                    ? t("fx.includesEstimatedOne")
                    : t("fx.includesEstimated", { count: periodEstCount })}
                </span>
              </>
            )}
          </small>
        </article>
      </section>
      <div className="overview-bottom">
        <section className="panel recent">
          <div className="panel-heading">
            <div>
              <h2>{t("overview.recentActivity")}</h2>
              <p>{t("overview.recentSubtitle")}</p>
            </div>
            <button
              className="text-button"
              onClick={() => onNavigate("Transactions")}
            >
              {t("overview.viewAll")}{" "}
              <ArrowRight size={15} className="rtl-flip" />
            </button>
          </div>
          <TransactionList
            items={recentItems}
            ledger={ledger}
            concealed={concealed}
            onEdit={(t) => onOpenModal({ kind: "transaction", item: t })}
          />
        </section>
        <section className="panel spending">
          <div className="panel-heading">
            <div>
              <button
                className="text-button"
                onClick={() => onNavigate("Reports")}
              >
                <h2>{t("overview.whereItWent")}</h2>
                <ArrowRight size={16} className="rtl-flip" />
              </button>
              <p>{t("overview.spendingByCategory")}</p>
            </div>
            <Tags size={18} className="muted" />
          </div>
          {summary.expense > 0 ? (
            <>
              <div className="donut" style={{ background: donutGradient }}>
                <div>
                  <small>{t("overview.totalSpent")}</small>
                  <b>{concealed(summary.expense)}</b>
                </div>
              </div>
              <div className="category-legend">
                {spending.map((c) => (
                  <div key={c.id}>
                    <span
                      className="color-dot"
                      style={{ background: c.color }}
                    />
                    <span>{c.name}</span>
                    <b>{concealed(c.total)}</b>
                    <small>
                      {Math.round((c.total / summary.expense) * 100)}%
                    </small>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <Empty
              title={t("overview.noSpendingTitle")}
              text={t("overview.noSpendingText")}
            />
          )}
        </section>
      </div>
      <section className="section">
        <div className="section-title">
          <h2>
            {t("overview.yourAccounts")}{" "}
            <span className="count">{ledger.accounts.length}</span>
          </h2>
          <button
            className="text-button"
            onClick={() => onNavigate("Accounts")}
          >
            {t("overview.viewAllAccounts")}{" "}
            <ArrowRight size={15} className="rtl-flip" />
          </button>
        </div>
        <div className="account-grid">
          {ledger.accounts.slice(0, 3).map((a: Account) => {
            const accCurr = accountCurrency(a);
            return (
              <button
                className="account-card"
                key={a.id}
                onClick={() => {
                  onSelectAccount(a.id);
                  onNavigate("Transactions");
                }}
              >
                <div className="account-top">
                  <span
                    className="account-symbol"
                    style={{ background: a.color + "18", color: a.color }}
                  >
                    {a.emoji || <Wallet size={20} />}
                  </span>
                  <span className="account-kind">{ACCOUNT_TYPES[a.type]}</span>
                </div>
                <h3>{a.name}</h3>
                <div className="account-bottom">
                  <strong>
                    {concealed(balance(a, ledger.transactions), accCurr)}
                  </strong>
                  <span>{accCurr}</span>
                </div>
              </button>
            );
          })}
          <button
            className="add-account-card"
            onClick={() => onOpenModal({ kind: "account" })}
          >
            <span>
              <Plus size={21} />
            </span>
            <b>{t("overview.addAnAccount")}</b>
            <small>{t("overview.bringMoneyTogether")}</small>
          </button>
        </div>
      </section>
      <DashboardRecurring
        ledger={ledger}
        month={month}
        concealed={concealed}
        busy={busy}
        onOpenRecurring={onOpenRecurring}
        onConfirm={onConfirmOccurrence}
      />
      <DashboardGoals
        ledger={ledger}
        concealed={concealed}
        onOpenGoals={() => onNavigate("Goals")}
        onAddGoal={onAddGoal}
        onContributeGoal={onContributeGoal}
      />
      <DashboardNetWorth
        ledger={ledger}
        concealed={concealed}
        onOpenNetWorth={() => onNavigate("Net Worth")}
      />
    </>
  );
}
