import React, { useEffect } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import type { AppLockConfig } from "../appLock";
import { pendingCapturedAlerts } from "../captureAlerts";
import type { Session } from "../client";
import type { ImportTransaction } from "../csv";
import type {
  Account,
  Budget,
  CapturedAlert,
  Ledger,
  Transaction,
} from "../domain";
import { translateText as uiText } from "../i18n";
import type { LearningStore } from "../ledger/learningStore";
import type { SmsAccountLink, SmsLinkAction } from "../mobile/smsLinks";
import type { SpendingItem } from "../OverviewPage";
import type { QuickAddDraft } from "../quickAdd";
import { MobileAccounts } from "./MobileAccounts";
import { MobileBottomNav, mobileTabs, type MobileTabId } from "./MobileBottomNav";
import { MobileHome } from "./MobileHome";
import { MobileInsights } from "./MobileInsights";
import { MobileMore } from "./MobileMore";
import { MobileQuickAddSheet } from "./MobileQuickAddSheet";
import { MobileSmsInbox } from "./MobileSmsInbox";
import { MobileTransactions } from "./MobileTransactions";
import { MobileTxDetailSheet } from "./MobileTxRow";
import { ProfilePage } from "../ProfilePage";
import type { UserProfile } from "../userProfile";

const SECONDARY_PAGES = new Set([
  "Recurring",
  "Goals",
  "Net Worth",
  "Reports",
  "Categories",
]);

export function MobileAppShell({
  page,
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
  busy,
  error,
  search,
  kindFilter,
  accountFilter,
  lockConfig,
  smsLinks,
  learningStore,
  quickAdd,
  editingQuickTx,
  selectedTx,
  onSelectTx,
  onNavigate,
  onBack,
  onToggleHidden,
  onChangeMonth,
  onSearch,
  onKindFilter,
  onAccountFilter,
  onOpenQuickAdd,
  onCloseQuickAdd,
  onQuickEditTx,
  onOpenFullTxEditor,
  onDeleteTx,
  onSaveTransaction,
  onSaveProfile,
  onAddAccount,
  onEditAccount,
  onDeleteAccount,
  onAddBudget,
  onEditBudget,
  onOpenSmsAutoCapture,
  onSmsLinkAction,
  onSmsLinksChange,
  onOpenUnparsedSms,
  unparsedSmsCount = 0,
  onOpenConfirmAmounts,
  estimatedCount = 0,
  onImportCapturedAlert,
  onDismissCapturedAlert,
  onAddCapturedAlert,
  onOpenRules,
  onOpenImport,
  onOpenSettings,
  onSignOut,
  onRetry,
  onPrimarySubpageAction,
  secondaryContent,
}: {
  page: string;
  ledger: Ledger;
  session: Session | null;
  userProfile: UserProfile;
  demo: boolean;
  online: boolean;
  month: string;
  net: number;
  summary: { income: number; expense: number; estimatedCount?: number };
  monthly: Transaction[];
  spending: SpendingItem[];
  hidden: boolean;
  busy: boolean;
  error: string;
  search: string;
  kindFilter: string;
  accountFilter: string;
  lockConfig: AppLockConfig | null;
  smsLinks: SmsAccountLink[];
  learningStore: LearningStore;
  quickAdd: Partial<QuickAddDraft> | null;
  editingQuickTx: Transaction | null;
  selectedTx: Transaction | null;
  onSelectTx: (tx: Transaction | null) => void;
  onNavigate: (next: string) => void;
  onBack: () => void;
  onToggleHidden: () => void;
  onChangeMonth: (nextMonth: string) => void;
  onSearch: (q: string) => void;
  onKindFilter: (k: string) => void;
  onAccountFilter: (id: string) => void;
  onOpenQuickAdd: (draft?: Partial<QuickAddDraft>) => void;
  onCloseQuickAdd: () => void;
  onQuickEditTx: (tx: Transaction) => void;
  onOpenFullTxEditor: (tx?: Transaction) => void;
  onDeleteTx: (tx: Transaction) => void;
  onSaveTransaction: (
    table: "transactions",
    value: Record<string, unknown>,
    id?: string,
  ) => Promise<void>;
  onSaveProfile: (
    next: UserProfile,
  ) => Promise<{ profile: UserProfile; syncedAvatar: boolean }>;
  onAddAccount: () => void;
  onEditAccount: (acc: Account) => void;
  onDeleteAccount: (acc: Account) => void;
  onAddBudget: (categoryId?: string) => void;
  onEditBudget: (budget: Budget) => void;
  onOpenSmsAutoCapture: (accountId?: string) => void;
  onSmsLinkAction: (action: SmsLinkAction) => void;
  onSmsLinksChange: (links: SmsAccountLink[]) => Promise<void>;
  onOpenUnparsedSms?: () => void;
  unparsedSmsCount?: number;
  onOpenConfirmAmounts?: (txId?: string) => void;
  estimatedCount?: number;
  onImportCapturedAlert: (
    alert: CapturedAlert,
    tx: ImportTransaction,
  ) => Promise<void>;
  onDismissCapturedAlert: (alertId: string) => Promise<void>;
  onAddCapturedAlert: (draft: Omit<CapturedAlert, "id">) => Promise<void>;
  onOpenRules: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
  onRetry: () => void;
  onPrimarySubpageAction: () => void;
  secondaryContent: React.ReactNode;
}) {
  useEffect(() => {
    document.body.classList.add("is-apk-mode");
    return () => document.body.classList.remove("is-apk-mode");
  }, []);

  const pendingAlerts = pendingCapturedAlerts(ledger.captured_alerts);
  const pendingAlertPreview = pendingAlerts
    .slice(0, 2)
    .map((a) => a.parsed_payee || a.sms_sender || a.subject)
    .filter(Boolean)
    .join(" · ");

  const activeTab: MobileTabId =
    page === "Overview"
      ? "Overview"
      : page === "Transactions"
        ? "Transactions"
        : page === "Insights" || page === "Budgets"
          ? "Insights"
          : page === "Accounts" ? "Accounts" : "More";

  const isSecondaryPage = SECONDARY_PAGES.has(page);
  const isSmsReview = page === "SmsReview";
  const isSubpage =
    isSecondaryPage || isSmsReview || page === "Accounts" || page === "Profile";
  const accountsById = new Map(ledger.accounts.map((a) => [a.id, a]));
  const categoriesById = new Map(ledger.categories.map((c) => [c.id, c]));
  const owner = demo ? "demo" : session?.user.id ?? "demo";

  return (
    <div className="m-app">
      {!isSmsReview && (
        <header className="m-companion-header">
          {(!isSubpage || page === "Accounts") && (
            <h1 className="m-page-title">{uiText(mobileTabs.find(tab => tab.id === activeTab)!.label)}</h1>
          )}
          <button type="button" className="m-add-action" disabled={busy}
            aria-label={uiText("Add transaction")} onClick={() => onOpenQuickAdd({})}>
            <Plus size={18} aria-hidden /> {uiText("Add")}
          </button>
        </header>
      )}
      <div
        key={page}
        className={isSubpage ? "m-subpage-stage" : "m-view-stage"}
      >
      {page === "Overview" && (
        <MobileHome
          ledger={ledger}
          demo={demo}
          online={online}
          month={month}
          net={net}
          summary={summary}
          monthly={monthly}
          spending={spending}
          hidden={hidden}
          pendingAlertCount={pendingAlerts.length}
          pendingAlertPreview={pendingAlertPreview}
          estimatedCount={estimatedCount}
          error={error}
          onToggleHidden={onToggleHidden}
          onChangeMonth={onChangeMonth}
          onOpenActivity={() => onNavigate("Transactions")}
          onOpenInsights={() => onNavigate("Insights")}
          onOpenAccounts={() => onNavigate("Accounts")}
          onOpenSmsReview={() => onNavigate("SmsReview")}
          onOpenConfirmAmounts={
            onOpenConfirmAmounts ? () => onOpenConfirmAmounts() : undefined
          }
          onSelectTransaction={onSelectTx}
          onExitDemo={onSignOut}
          onRetry={onRetry}
        />
      )}

      {page === "Transactions" && (
        <MobileTransactions
          ledger={ledger}
          monthly={monthly}
          month={month}
          search={search}
          kindFilter={kindFilter}
          accountFilter={accountFilter}
          hidden={hidden}
          pendingAlertCount={pendingAlerts.length}
          onChangeMonth={onChangeMonth}
          onSearch={onSearch}
          onKindFilter={onKindFilter}
          onAccountFilter={onAccountFilter}
          onSelectTransaction={onSelectTx}
          onOpenSmsReview={() => onNavigate("SmsReview")}
        />
      )}

      {(page === "Insights" || page === "Budgets") && (
        <MobileInsights
          key={page}
          ledger={ledger}
          monthly={monthly}
          spending={spending}
          month={month}
          hidden={hidden}
          initialSubTab={page === "Budgets" ? "budgets" : "analytics"}
          onChangeMonth={onChangeMonth}
          onAddBudget={onAddBudget}
          onEditBudget={onEditBudget}
        />
      )}

      {page === "Accounts" && (
        <MobileAccounts
          ledger={ledger}
          monthly={monthly}
          net={net}
          hidden={hidden}
          smsLinks={smsLinks}
          onAddAccount={onAddAccount}
          onEditAccount={onEditAccount}
          onDeleteAccount={onDeleteAccount}
          onViewTransactions={(accountId) => {
            onNavigate("Transactions");
            onAccountFilter(accountId);
          }}
          onOpenSmsAutoCapture={onOpenSmsAutoCapture}
        />
      )}

      {isSmsReview && (
        <MobileSmsInbox
          ledger={ledger}
          owner={owner}
          learning={learningStore}
          smsLinks={smsLinks}
          onBack={onBack}
          onImportAlert={onImportCapturedAlert}
          onDismissAlert={onDismissCapturedAlert}
          onAddAlert={onAddCapturedAlert}
          demo={demo}
          onLinkAction={onSmsLinkAction}
          onLinksChange={onSmsLinksChange}
        />
      )}

      {page === "More" && (
        <MobileMore
          ledger={ledger}
          session={session}
          userProfile={userProfile}
          demo={demo}
          online={online}
          hidden={hidden}
          lockConfig={lockConfig}
          pendingAlertCount={pendingAlerts.length}
          unparsedSmsCount={unparsedSmsCount}
          estimatedCount={estimatedCount}
          smsLinks={smsLinks}
          onNavigate={onNavigate}
          onOpenSmsReview={() => onNavigate("SmsReview")}
          onOpenUnparsedSms={onOpenUnparsedSms}
          onOpenConfirmAmounts={onOpenConfirmAmounts}
          onOpenRules={onOpenRules}
          onOpenImport={onOpenImport}
          onOpenSettings={onOpenSettings}
          onSignOut={onSignOut}
        />
      )}

      {page === "Profile" && (
        <ProfilePage
          profile={userProfile}
          session={session}
          demo={demo}
          ledger={ledger}
          mobile
          onSaveProfile={onSaveProfile}
          onOpenSettings={onOpenSettings}
          onSignOut={onSignOut}
          onBack={onBack}
        />
      )}

      {isSecondaryPage && (
        <>
          <div className="m-subpage-bar">
            <div className="m-subpage-left">
              <button
                type="button"
                className="m-icon-circle"
                aria-label={uiText("Back")}
                onClick={onBack}
              >
                <ArrowLeft size={16} className="rtl-flip" />
              </button>
              <h1 className="m-page-title" style={{ fontSize: 18 }}>
                {uiText(page)}
              </h1>
            </div>
            {page !== "Reports" && (
              <button
                type="button"
                className="m-pill-btn is-brand"
                disabled={busy}
                onClick={onPrimarySubpageAction}
              >
                <Plus size={14} /> {uiText("Add")}
              </button>
            )}
          </div>
          <div className="m-subpage-body">{secondaryContent}</div>
        </>
      )}
      </div>

      {!isSmsReview && (
        <MobileBottomNav
          activeTab={activeTab}
          pendingAlertCount={pendingAlerts.length + unparsedSmsCount}
          onSelectTab={(tab) => onNavigate(tab)}
        />
      )}

      {selectedTx && (
        <MobileTxDetailSheet
          tx={selectedTx}
          category={
            selectedTx.category_id
              ? categoriesById.get(selectedTx.category_id)
              : undefined
          }
          account={accountsById.get(selectedTx.account_id)}
          toAccount={
            selectedTx.to_account_id
              ? accountsById.get(selectedTx.to_account_id)
              : undefined
          }
          hidden={hidden}
          busy={busy}
          onClose={() => onSelectTx(null)}
          onQuickEdit={onQuickEditTx}
          onFullEdit={onOpenFullTxEditor}
          onConfirmAmount={
            onOpenConfirmAmounts
              ? (tx) => onOpenConfirmAmounts(tx.id)
              : undefined
          }
          onDelete={onDeleteTx}
        />
      )}

      {(quickAdd || editingQuickTx) && (
        <MobileQuickAddSheet
          ledger={ledger}
          initialDraft={quickAdd ?? undefined}
          editingTx={editingQuickTx}
          busy={busy}
          online={online}
          demo={demo}
          onClose={onCloseQuickAdd}
          onSave={onSaveTransaction}
          onAddAccount={onAddAccount}
          onOpenFullEditor={onOpenFullTxEditor}
        />
      )}
    </div>
  );
}
