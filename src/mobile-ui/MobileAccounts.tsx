import { useMemo, useState } from "react";
import {
  ArrowLeft,
  MessageSquareText,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  X,
} from "lucide-react";
import { computeCardSummary } from "../debtTools";
import {
  accountCurrency,
  balance,
  money,
  reportingCurrency,
  today,
  type Account,
  type Ledger,
  type Transaction,
} from "../domain";
import { translateText as uiText } from "../i18n";
import type { SmsAccountLink } from "../mobile/smsLinks";

function accountTypeLabel(type: Account["type"]): string {
  switch (type) {
    case "current":
      return uiText("Checking");
    case "savings":
      return uiText("Savings");
    case "credit_card":
      return uiText("Credit Card");
    case "cash":
      return uiText("Cash");
    default:
      return uiText("Account");
  }
}

export function MobileAccounts({
  ledger,
  monthly,
  net,
  hidden,
  smsLinks,
  onBack,
  onAddAccount,
  onEditAccount,
  onDeleteAccount,
  onViewTransactions,
  onOpenSmsAutoCapture,
}: {
  ledger: Ledger;
  monthly: Transaction[];
  net: number;
  hidden: boolean;
  smsLinks: SmsAccountLink[];
  onBack: () => void;
  onAddAccount: () => void;
  onEditAccount: (acc: Account) => void;
  onDeleteAccount: (acc: Account) => void;
  onViewTransactions: (accountId: string) => void;
  onOpenSmsAutoCapture: (accountId?: string) => void;
}) {
  const [selectedAcc, setSelectedAcc] = useState<Account | null>(null);
  const todayIso = today();
  const repCurr = reportingCurrency(ledger);

  const linksByAccount = useMemo(() => {
    const map = new Map<string, SmsAccountLink[]>();
    for (const l of smsLinks) {
      if (!l.enabled) continue;
      const list = map.get(l.account_id);
      if (list) list.push(l);
      else map.set(l.account_id, [l]);
    }
    return map;
  }, [smsLinks]);

  const monthFlowByAccount = useMemo(() => {
    const map = new Map<string, { inflow: number; outflow: number }>();
    for (const tx of monthly) {
      const from = map.get(tx.account_id) ?? { inflow: 0, outflow: 0 };
      if (tx.type === "income") from.inflow += tx.amount;
      else from.outflow += tx.amount;
      map.set(tx.account_id, from);
      if (tx.type === "transfer" && tx.to_account_id) {
        const to = map.get(tx.to_account_id) ?? { inflow: 0, outflow: 0 };
        to.inflow += tx.to_amount ?? tx.amount;
        map.set(tx.to_account_id, to);
      }
    }
    return map;
  }, [monthly]);

  const fmt = (minorVal: number, curr = repCurr) =>
    hidden ? "••••••" : money(minorVal, curr);

  return (
    <div className="m-page">
      <div className="m-page-head">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className="m-icon-circle"
            aria-label={uiText("Back")}
            onClick={onBack}
          >
            <ArrowLeft size={16} className="rtl-flip" />
          </button>
          <div>
            <h1 className="m-page-title">{uiText("Accounts")}</h1>
            <div className="m-page-sub m-num">
              {uiText("Net")} {fmt(net, repCurr)}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="m-pill-btn is-brand"
          onClick={onAddAccount}
        >
          <Plus size={14} /> {uiText("New")}
        </button>
      </div>

      {ledger.accounts.length === 0 ? (
        <div className="m-empty">
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--m-text)" }}>
            {uiText("No accounts yet")}
          </div>
          <div style={{ fontSize: 12 }}>
            {uiText("Add your bank accounts, credit cards, or cash wallets.")}
          </div>
          <button
            type="button"
            className="m-pill-btn is-brand"
            onClick={onAddAccount}
          >
            <Plus size={14} /> {uiText("Add account")}
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {ledger.accounts.map((acc) => {
            const bal = balance(acc, ledger.transactions);
            const accCurr = accountCurrency(acc);
            const accentColor = acc.color || "var(--m-accent)";
            const accLinks = linksByAccount.get(acc.id) ?? [];
            const firstLink = accLinks[0];
            const smsLabel = firstLink
              ? `${firstLink.senders[0] ?? "SMS"}${firstLink.card_last4 ? ` ••${firstLink.card_last4}` : ""}`
              : null;

            const isCredit = acc.type === "credit_card";
            const cardSummary = isCredit
              ? computeCardSummary(acc, bal, ledger.transactions, todayIso)
              : null;
            const flow = monthFlowByAccount.get(acc.id) ?? {
              inflow: 0,
              outflow: 0,
            };

            return (
              <button
                key={acc.id}
                type="button"
                className="m-acc-matte"
                onClick={() => setSelectedAcc(acc)}
              >
                <div
                  className="m-acc-stripe"
                  style={{ background: accentColor }}
                  aria-hidden
                />

                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--m-muted)",
                      }}
                    >
                      {acc.emoji ? `${acc.emoji} ` : ""}
                      {accountTypeLabel(acc.type)} · {accCurr}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 800, marginTop: 2 }}>
                      {acc.name}
                    </div>
                  </div>
                  {smsLabel ? (
                    <span className="m-mini-tag">{smsLabel}</span>
                  ) : (
                    <span
                      className="m-mini-tag"
                      style={{ background: "var(--m-surface-2)", color: "var(--m-muted)" }}
                    >
                      {uiText("Manual")}
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                  <div className="m-num" style={{ fontSize: 23, fontWeight: 800 }}>
                    {fmt(bal, accCurr)}
                  </div>
                  {!isCredit && (
                    <div className="m-num" style={{ fontSize: 11.5, color: "var(--m-text-2)" }}>
                      <span style={{ color: "var(--m-accent)", fontWeight: 700 }}>
                        {hidden ? "••" : `+${money(flow.inflow, accCurr)}`}
                      </span>{" "}
                      /{" "}
                      <span>{hidden ? "••" : `−${money(flow.outflow, accCurr)}`}</span>
                    </div>
                  )}
                </div>

                {cardSummary && cardSummary.creditLimitFils > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <div className="m-bar-track" style={{ height: 5 }}>
                      <div
                        className="m-bar-fill"
                        style={{
                          width: `${Math.min(100, cardSummary.utilizationPct)}%`,
                          background: accentColor,
                        }}
                      />
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 11,
                        color: "var(--m-muted)",
                      }}
                    >
                      <span className="m-num">
                        {Math.round(cardSummary.utilizationPct)}% {uiText("of")}{" "}
                        {fmt(cardSummary.creditLimitFils, accCurr)}
                      </span>
                      {acc.payment_due_day && (
                        <span>
                          {uiText("Due")} {acc.payment_due_day}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {selectedAcc && (
        <div
          className="m-sheet-backdrop"
          role="presentation"
          onClick={() => setSelectedAcc(null)}
        >
          <div
            className="m-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={selectedAcc.name}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="m-sheet-handle" aria-hidden />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>
                  {selectedAcc.name}
                </div>
                <div className="m-num" style={{ fontSize: 12.5, color: "var(--m-muted)" }}>
                  {accountTypeLabel(selectedAcc.type)} ·{" "}
                  {fmt(
                    balance(selectedAcc, ledger.transactions),
                    accountCurrency(selectedAcc),
                  )}
                </div>
              </div>
              <button
                type="button"
                className="m-icon-circle"
                aria-label={uiText("Close")}
                onClick={() => setSelectedAcc(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="m-list-card">
              <button
                type="button"
                className="m-pref-row"
                onClick={() => {
                  const id = selectedAcc.id;
                  setSelectedAcc(null);
                  onViewTransactions(id);
                }}
              >
                <span className="m-pref-left">
                  <ReceiptText size={16} /> {uiText("View Activity")}
                </span>
              </button>
              <button
                type="button"
                className="m-pref-row"
                onClick={() => {
                  const id = selectedAcc.id;
                  setSelectedAcc(null);
                  onOpenSmsAutoCapture(id);
                }}
              >
                <span className="m-pref-left">
                  <MessageSquareText size={16} /> {uiText("SMS Auto-Capture & Backfill")}
                </span>
              </button>
              <button
                type="button"
                className="m-pref-row"
                onClick={() => {
                  const acc = selectedAcc;
                  setSelectedAcc(null);
                  onEditAccount(acc);
                }}
              >
                <span className="m-pref-left">
                  <Pencil size={16} /> {uiText("Edit Account")}
                </span>
              </button>
              <button
                type="button"
                className="m-pref-row is-danger"
                onClick={() => {
                  const acc = selectedAcc;
                  setSelectedAcc(null);
                  onDeleteAccount(acc);
                }}
              >
                <span className="m-pref-left">
                  <Trash2 size={16} /> {uiText("Delete Account")}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
