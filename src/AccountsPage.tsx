import { translateText as uiText } from "./i18n";
import { useState } from "react";
import {
  ArrowRight,
  Calculator,
  Ellipsis,
  MessageSquareText,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from "lucide-react";
import { computeCardSummary, type CardSummary } from "./debtTools";
import { AccountActionSheet } from "./AccountActionSheet";
import { DebtToolsModal } from "./DebtToolsModal";
import {
  accountCurrency,
  balance,
  reportingCurrency,
  today,
  type Account,
  type Ledger,
} from "./domain";
import { ACCOUNT_TYPES, type EditorModalState } from "./EditorModal";
import type { SmsAccountLink } from "./mobile/smsLinks";
import { Empty } from "./TransactionList";

function formatShortWindow(start: string, end: string): string {
  return `${start.slice(5)} – ${end.slice(5)}`;
}

function dueBadgeText(summary: CardSummary): string | null {
  if (!summary.nextDueDate || summary.daysUntilDue === null) return null;
  if (summary.daysUntilDue === 0) return "Due today";
  if (summary.daysUntilDue === 1) return "Due tomorrow";
  if (summary.daysUntilDue <= 14) return `Due in ${summary.daysUntilDue}d`;
  return `Due ${summary.nextDueDate.slice(5)}`;
}

function dueBadgeClass(summary: CardSummary): string {
  if (summary.daysUntilDue === null) return "cc-due-badge";
  if (summary.daysUntilDue <= 2) return "cc-due-badge is-urgent";
  if (summary.daysUntilDue <= 7) return "cc-due-badge is-soon";
  return "cc-due-badge";
}

function utilFillClass(pct: number): string {
  if (pct >= 70) return "cc-util-fill is-high";
  if (pct >= 30) return "cc-util-fill is-warn";
  return "cc-util-fill";
}

export function AccountsPage({
  ledger,
  net,
  density,
  busy,
  concealed,
  balanceNote,
  smsLinks = [],
  onSelectAccount,
  onOpenModal,
  onDeleteAccount,
  onOpenSmsAutoCapture,
}: {
  ledger: Ledger;
  net: number;
  density: "compact" | "relaxed";
  busy: boolean;
  concealed: (v: number, currency?: string) => string;
  balanceNote: (a: Account, short?: boolean) => string;
  smsLinks?: SmsAccountLink[];
  onSelectAccount: (accountId: string) => void;
  onOpenModal: (modal: EditorModalState) => void;
  onDeleteAccount: (account: Account) => void;
  onOpenSmsAutoCapture?: (accountId?: string) => void;
}) {
  const [debtToolsOpen, setDebtToolsOpen] = useState(false);
  const [actionAccount, setActionAccount] = useState<Account | null>(null);
  function phoneActions(account: Account) {
    return (
      <button className="icon-button phone-account-trigger" type="button"
        aria-haspopup="dialog" aria-label={`${uiText("Actions")} · ${account.name}`}
        onClick={() => setActionAccount(account)}>
        <Ellipsis size={20} />
      </button>
    );
  }
  const todayIso = today();
  const repCurr = reportingCurrency(ledger);

  return (
    <>
      <div className="accounts-summary accounts-summary-bar">
        <div style={{ display: "grid", gap: "4px" }}>
          <span className="muted" style={{ fontSize: "0.85rem" }}>
            {uiText("Total net balance")} ({repCurr})
          </span>
          <strong style={{ fontSize: "1.65rem", lineHeight: 1.15 }}>
            {concealed(net, repCurr)}
          </strong>
          <small className="muted">
            {uiText(
              "Credit card debt is shown as a negative balance. Enter a negative balance for amounts you owe.",
            )}
          </small>
        </div>
        <div className="accounts-summary-actions">
          {onOpenSmsAutoCapture && (
            <button
              type="button"
              className="secondary"
              onClick={() => onOpenSmsAutoCapture()}
            >
              <MessageSquareText size={16} /> {uiText("SMS Auto-Capture")}
              {smsLinks.length > 0 ? ` (${smsLinks.length})` : ""}
            </button>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => setDebtToolsOpen(true)}
          >
            <Calculator size={16} /> {uiText("Debt payoff planner")}{" "}
          </button>
        </div>
      </div>
      {density === "compact" ? (
        <section className="panel compact-list">
          <div className="compact-head accounts" aria-hidden>
            <span>{uiText("Account")}</span>
            <span>{uiText("Type")}</span>
            <span>{uiText("Balance set")}</span>
            <span className="num">{uiText("Balance")}</span>
            <span />
          </div>
          {ledger.accounts.map((a) => {
            const value = balance(a, ledger.transactions);
            const accCurr = accountCurrency(a);
            const cardSummary =
              a.type === "credit_card"
                ? computeCardSummary(a, value, ledger.transactions, todayIso)
                : null;
            const dueLabel = cardSummary ? dueBadgeText(cardSummary) : null;
            return (
              <div className="compact-row accounts" key={a.id}>
                <button
                  className="compact-name"
                  onClick={() => onSelectAccount(a.id)}
                  title={`View ${a.name} transactions`}
                >
                  <span
                    className="compact-symbol"
                    style={{
                      background: a.color + "18",
                      color: a.color,
                    }}
                  >
                    {a.emoji || <Wallet size={15} />}
                  </span>
                  <span>
                    <b>
                      {a.name}{" "}
                      {a.household_id && (
                        <span className="shared-badge">{uiText("Shared")}</span>
                      )}
                    </b>
                    {cardSummary &&
                      (cardSummary.creditLimitFils > 0 || dueLabel) && (
                        <span className="compact-cc-sub">
                          {cardSummary.creditLimitFils > 0 && (
                            <span>
                              {cardSummary.utilizationPct.toFixed(0)}
                              {uiText("% used ·")}{" "}
                              {concealed(cardSummary.availableCreditFils, accCurr)}{" "}
                              {uiText("avail")}{" "}
                            </span>
                          )}
                          {dueLabel && (
                            <span className={dueBadgeClass(cardSummary)}>
                              {dueLabel}
                            </span>
                          )}
                        </span>
                      )}
                  </span>
                </button>
                <span className="muted">
                  {ACCOUNT_TYPES[a.type]} · {accCurr}
                </span>
                <span className="muted">{balanceNote(a, true)}</span>
                <strong className={`num ${value < 0 ? "is-negative" : ""}`}>
                  {concealed(value, accCurr)}
                </strong>
                {phoneActions(a)}
                <span className="compact-actions desktop-account-actions">
                  {onOpenSmsAutoCapture && (
                    <button
                      className="icon-button"
                      title={
                        smsLinks.some((l) => l.account_id === a.id)
                          ? "Manage linked SMS sender"
                          : "Link SMS sender"
                      }
                      aria-label={`Link SMS for ${a.name}`}
                      onClick={() => onOpenSmsAutoCapture(a.id)}
                    >
                      <MessageSquareText size={14} />
                    </button>
                  )}
                  <button
                    className="icon-button"
                    aria-label={`Edit ${a.name}`}
                    onClick={() => onOpenModal({ kind: "account", item: a })}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="icon-button"
                    disabled={busy}
                    aria-label={`Delete ${a.name}`}
                    onClick={() => onDeleteAccount(a)}
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </div>
            );
          })}
          {!ledger.accounts.length && (
            <Empty
              title={uiText("No accounts yet")}
              text="Add a current, savings, credit card or cash account."
            />
          )}
        </section>
      ) : (
        <div className="account-grid full">
          {ledger.accounts.map((a) => {
            const value = balance(a, ledger.transactions);
            const accCurr = accountCurrency(a);
            const linked = smsLinks.filter((l) => l.account_id === a.id);
            const cardSummary =
              a.type === "credit_card"
                ? computeCardSummary(a, value, ledger.transactions, todayIso)
                : null;
            const dueLabel = cardSummary ? dueBadgeText(cardSummary) : null;
            return (
              <article className="account-card" key={a.id}>
                <div className="account-top">
                  <span
                    className="account-symbol"
                    style={{ background: a.color + "18", color: a.color }}
                  >
                    {a.emoji || <Wallet size={22} />}
                  </span>
                  <span className="account-kind">
                    {ACCOUNT_TYPES[a.type]} · {accCurr}
                  </span>
                  {phoneActions(a)}
                  <div className="row-actions desktop-account-actions">
                    {onOpenSmsAutoCapture && (
                      <button
                        className="icon-button"
                        title={
                          linked.length
                            ? "Manage linked SMS sender"
                            : "Link SMS sender"
                        }
                        aria-label={`Link SMS for ${a.name}`}
                        onClick={() => onOpenSmsAutoCapture(a.id)}
                      >
                        <MessageSquareText size={15} />
                      </button>
                    )}
                    <button
                      className="icon-button"
                      aria-label={`Edit ${a.name}`}
                      onClick={() => onOpenModal({ kind: "account", item: a })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      className="icon-button"
                      disabled={busy}
                      aria-label={`Delete ${a.name}`}
                      onClick={() => onDeleteAccount(a)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                <h3>
                  {a.name}{" "}
                  {a.household_id && (
                    <span className="shared-badge">{uiText("Shared")}</span>
                  )}{" "}
                  {linked.length > 0 && onOpenSmsAutoCapture && (
                    <button
                      type="button"
                      className="sms-account-badge"
                      onClick={() => onOpenSmsAutoCapture(a.id)}
                    >
                      <MessageSquareText size={11} />{" "}
                      {linked[0].senders[0]}
                      {linked[0].card_last4 ? ` ••${linked[0].card_last4}` : ""}
                    </button>
                  )}
                </h3>
                <strong className="large-amount">
                  {concealed(value, accCurr)}
                </strong>
                <p className="muted small">{balanceNote(a)}</p>
                {cardSummary && (
                  <div className="cc-meta">
                    {cardSummary.creditLimitFils > 0 && (
                      <>
                        <div className="cc-util-row">
                          <span>
                            {" "}
                            {uiText("Utilization")}{" "}
                            <b>{cardSummary.utilizationPct.toFixed(1)}%</b>
                          </span>
                          <span>
                            {concealed(cardSummary.availableCreditFils, accCurr)}{" "}
                            {uiText("available")}{" "}
                          </span>
                        </div>
                        <div
                          className="cc-util-bar"
                          role="progressbar"
                          aria-valuenow={Math.min(
                            100,
                            Math.round(cardSummary.utilizationPct),
                          )}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${a.name} credit utilization`}
                        >
                          <div
                            className={utilFillClass(
                              cardSummary.utilizationPct,
                            )}
                            style={{
                              width: `${Math.min(100, cardSummary.utilizationPct)}%`,
                            }}
                          />
                        </div>
                      </>
                    )}
                    <div className="cc-details-row">
                      <span>
                        {" "}
                        {uiText("Cycle")}{" "}
                        {formatShortWindow(
                          cardSummary.statementWindow.start,
                          cardSummary.statementWindow.end,
                        )}
                        : <b>{concealed(cardSummary.statementBalanceFils, accCurr)}</b>
                      </span>
                      {dueLabel && (
                        <span className={dueBadgeClass(cardSummary)}>
                          {dueLabel}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <button
                  className="text-button"
                  onClick={() => onSelectAccount(a.id)}
                >
                  {" "}
                  {uiText("View transactions")} <ArrowRight size={15} />
                </button>
              </article>
            );
          })}
          <button
            className="add-account-card"
            onClick={() => onOpenModal({ kind: "account" })}
          >
            <span>
              <Plus size={22} />
            </span>
            <b>{uiText("Add an account")}</b>
            <small>{uiText("Current, savings, credit card or cash")}</small>
          </button>
        </div>
      )}
      {actionAccount && (
        <AccountActionSheet name={actionAccount.name} description={ACCOUNT_TYPES[actionAccount.type]}
          onClose={() => setActionAccount(null)}>
          <div className="m-list-card" onClick={(event) => { if ((event.target as HTMLElement).closest("button")) setActionAccount(null); }}>
            <button className="m-pref-row" onClick={() => onSelectAccount(actionAccount.id)}>{uiText("View transactions")}</button>
            {onOpenSmsAutoCapture && <button className="m-pref-row" onClick={() => onOpenSmsAutoCapture(actionAccount.id)}>{uiText("SMS Auto-Capture & Backfill")}</button>}
            <button className="m-pref-row" onClick={() => onOpenModal({ kind: "account", item: actionAccount })}>{uiText("Edit Account")}</button>
            <button className="m-pref-row is-danger" disabled={busy} onClick={() => onDeleteAccount(actionAccount)}>{uiText("Delete Account")}</button>
          </div>
        </AccountActionSheet>
      )}
      {debtToolsOpen && (
        <DebtToolsModal
          ledger={ledger}
          concealed={concealed}
          onClose={() => setDebtToolsOpen(false)}
        />
      )}
    </>
  );
}
