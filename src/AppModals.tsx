import { Suspense, lazy, useState, useEffect, type ReactNode } from "react";
import { planAccountDeletion } from "./accountDeletion";
import { BulkEdit } from "./BulkEdit";
import { BudgetEditorModal, type BudgetDraft } from "./BudgetsView";
import { planCategoryDeletion } from "./categoryDeletion";
import {
  backend,
  createLearningStore,
  createPresetStore,
  type Session,
} from "./client";
import type { ImportTransaction } from "./csv";
import { DataBackup } from "./DataBackup";
import type { FuloosBackup, RestoreMode } from "./backup";
import { DeleteAccountDialog } from "./DeleteAccount";
import { DeleteCategoriesDialog } from "./DeleteCategories";
import { DeleteMoneyAccountDialog } from "./DeleteMoneyAccount";
import { DeleteTransactionsDialog } from "./DeleteTransactions";
import {
  accountCurrency,
  emptyLedger,
  type Account,
  type Budget,
  type CapturedAlert,
  type Category,
  type EncryptedSmsClusterRecord,
  type Ledger,
  type RecurringOccurrenceRecord,
  type RecurringSchedule,
  type Transaction,
  type TransactionRule,
  type UserSettings,
} from "./domain";
import { ConfirmAmountsModal } from "./ConfirmAmountsModal";
import { Editor, type EditorModalState } from "./EditorModal";
import { RulesManagerModal } from "./RulesManager";
import { ConfirmOccurrenceModal, RecurringEditorModal } from "./RecurringView";
import { HouseholdSettings } from "./HouseholdSettings";
import { NotificationSettings } from "./NotificationSettings";
import { SettingsDialog } from "./Settings";
import { TeachSmsModal, type TeachSmsTarget } from "./TeachSmsModal";
import { UnparsedSmsModal } from "./UnparsedSmsModal";
import { planTransactionDeletion } from "./transactionDeletion";
import type {
  InboxDryRunSenderStats,
  UnparsedSmsItem,
} from "./mobile/platformBridge";
import { normalizeSender, type SmsAccountLink, type SmsLinkAction } from "./mobile/smsLinks";
import type { LearnedTemplate } from "./sms/types";

const CsvImport = lazy(() =>
  import("./CsvImport").then((m) => ({ default: m.CsvImport })),
);
const SmsImport = lazy(() =>
  import("./SmsImport").then((m) => ({ default: m.SmsImport })),
);
const PdfImport = lazy(() =>
  import("./PdfImport").then((m) => ({ default: m.PdfImport })),
);
const CaptureAlertsModal = lazy(() =>
  import("./CaptureAlertsModal").then((m) => ({
    default: m.CaptureAlertsModal,
  })),
);
const SmsAutoCaptureModal = lazy(() =>
  import("./SmsAutoCaptureModal").then((m) => ({
    default: m.SmsAutoCaptureModal,
  })),
);

export function AppModals({
  demo,
  session,
  ledger,
  setLedger,
  busy,
  hidden,
  concealed,
  load,
  save,
  settingsOpen,
  setSettingsOpen,
  onSaveUserSettings,
  confirmAmountsOpen = false,
  confirmAmountsTxId,
  setConfirmAmountsOpen,
  onConfirmForeignAmount,
  unparsedSmsOpen = false,
  setUnparsedSmsOpen,
  unparsedSmsItems = [],
  onDismissUnparsedSms,
  onDismissUnparsedMany,
  smsOwnerKey,
  onTeachUnparsedSms,
  onUploadEncryptedClusters,
  learnedTemplates = [],
  onStageToInbox,
  onOpenTriageInbox,
  onUnparsedAdded,
  teachSmsTarget = null,
  setTeachSmsTarget,
  onSaveLearnedTemplate,
  onRunInboxDryRun,
  smsSettingsSection,
  deleteOpen,
  setDeleteOpen,
  accountToDelete,
  setAccountToDelete,
  deleteMoneyAccount,
  categoriesToDelete,
  setCategoriesToDelete,
  deleteCategories,
  transactionsToDelete,
  setTransactionsToDelete,
  deleteTransactions,
  bulkItems,
  setBulkItems,
  bulkUpdate,
  importOpen,
  setImportOpen,
  smsOpen,
  setSmsOpen,
  pdfOpen,
  setPdfOpen,
  captureAlertsOpen,
  setCaptureAlertsOpen,
  smsAutoCaptureOpen,
  smsAutoCaptureAccountId,
  smsLinkAction,
  setSmsAutoCaptureOpen,
  smsLinks,
  onSmsLinksChange,
  pendingAlertCount,
  onImportCapturedAlert,
  onDismissCapturedAlert,
  onAddCapturedAlert,
  importTransactions,
  createCategories,
  presetStore,
  learningStore,
  recurringModal,
  setRecurringModal,
  saveRecurring,
  unlinkOccurrence,
  budgetModal,
  setBudgetModal,
  saveBudget,
  confirmOcc,
  setConfirmOcc,
  confirmCreateOccurrence,
  confirmLinkOccurrence,
  modal,
  setModal,
  rulesOpen,
  setRulesOpen,
  saveRule,
  deleteRule,
  restoreBackup,
  security,
}: {
  demo: boolean;
  session: Session | null;
  ledger: Ledger;
  setLedger: (l: Ledger) => void;
  busy: boolean;
  hidden: boolean;
  concealed: (v: number, currency?: string) => string;
  load: () => Promise<void>;
  save: (
    table: "accounts" | "categories" | "transactions",
    value: Record<string, unknown>,
    id?: string,
    options?: { receiptFile?: File | null; removeReceipt?: boolean },
  ) => Promise<void>;
  rulesOpen: boolean;
  setRulesOpen: (v: boolean) => void;
  saveRule: (rule: Omit<TransactionRule, "id">, id?: string) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
  settingsOpen: boolean;
  setSettingsOpen: (v: boolean) => void;
  onSaveUserSettings?: (next: UserSettings) => void;
  confirmAmountsOpen?: boolean;
  confirmAmountsTxId?: string | null;
  setConfirmAmountsOpen?: (v: boolean) => void;
  onConfirmForeignAmount?: (
    tx: Transaction,
    patch: Pick<Transaction, "amount" | "fx_rate" | "fx_source" | "fx_status">,
  ) => Promise<void>;
  unparsedSmsOpen?: boolean;
  setUnparsedSmsOpen?: (v: boolean) => void;
  unparsedSmsItems?: UnparsedSmsItem[];
  onDismissUnparsedSms?: (item: UnparsedSmsItem) => void;
  onDismissUnparsedMany?: (items: UnparsedSmsItem[]) => Promise<void> | void;
  smsOwnerKey: string;
  onTeachUnparsedSms?: (items: UnparsedSmsItem[]) => void;
  onUploadEncryptedClusters?: (
    clusters: Omit<EncryptedSmsClusterRecord, "id">[],
  ) => Promise<void>;
  learnedTemplates?: LearnedTemplate[];
  onStageToInbox?: (
    drafts: Omit<CapturedAlert, "id">[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<number>;
  onOpenTriageInbox?: () => void;
  onUnparsedAdded?: () => void;
  teachSmsTarget?: TeachSmsTarget | null;
  setTeachSmsTarget?: (target: TeachSmsTarget | null) => void;
  onSaveLearnedTemplate?: (
    template: LearnedTemplate,
    target: TeachSmsTarget,
  ) => Promise<void> | void;
  onRunInboxDryRun?: () => Promise<{ supported: boolean; senders: InboxDryRunSenderStats[] }>;
  smsSettingsSection?: ReactNode;
  deleteOpen: boolean;
  setDeleteOpen: (v: boolean) => void;
  accountToDelete: Account | null;
  setAccountToDelete: (a: Account | null) => void;
  deleteMoneyAccount: (a: Account) => void;
  categoriesToDelete: string[] | null;
  setCategoriesToDelete: (ids: string[] | null) => void;
  deleteCategories: (ids: string[], target: string | null) => void;
  transactionsToDelete: string[] | null;
  setTransactionsToDelete: (ids: string[] | null) => void;
  deleteTransactions: (ids: string[]) => void;
  bulkItems: Transaction[] | null;
  setBulkItems: (items: Transaction[] | null) => void;
  bulkUpdate: (
    rows: Transaction[],
    progress: (records: Transaction[]) => void,
  ) => Promise<void>;
  importOpen: boolean;
  setImportOpen: (v: boolean) => void;
  smsOpen: boolean;
  setSmsOpen: (v: boolean) => void;
  pdfOpen: boolean;
  setPdfOpen: (v: boolean) => void;
  captureAlertsOpen: boolean;
  setCaptureAlertsOpen: (v: boolean) => void;
  smsAutoCaptureOpen: boolean;
  smsAutoCaptureAccountId?: string;
  smsLinkAction?: SmsLinkAction;
  setSmsAutoCaptureOpen: (v: boolean) => void;
  smsLinks: SmsAccountLink[];
  onSmsLinksChange: (next: SmsAccountLink[]) => Promise<void>;
  pendingAlertCount: number;
  onImportCapturedAlert: (
    alert: CapturedAlert,
    tx: ImportTransaction,
  ) => Promise<void>;
  onDismissCapturedAlert: (alertId: string) => Promise<void>;
  onAddCapturedAlert: (draft: Omit<CapturedAlert, "id">) => Promise<void>;
  importTransactions: (
    rows: ImportTransaction[],
    progress: (n: number) => void,
    source?: string,
    onSaved?: (n: number) => void,
    paired?: Transaction[],
    confirmExistingSms?: boolean,
  ) => Promise<void>;
  createCategories: (
    rows: Omit<Category, "id">[],
    progress: (n: number) => void,
  ) => Promise<void>;
  presetStore: ReturnType<typeof createPresetStore>;
  learningStore: ReturnType<typeof createLearningStore>;
  recurringModal: {
    open: true;
    item?: RecurringSchedule;
    initialDraft?: Partial<Omit<RecurringSchedule, "id">>;
  } | null;
  setRecurringModal: (v: null) => void;
  saveRecurring: (
    value: Omit<RecurringSchedule, "id">,
    id?: string,
  ) => Promise<void>;
  unlinkOccurrence: (occurrenceId: string) => Promise<void>;
  budgetModal: { item?: Budget; draft?: Partial<BudgetDraft> } | null;
  setBudgetModal: (v: null) => void;
  saveBudget: (value: BudgetDraft, id?: string) => Promise<void>;
  confirmOcc: {
    schedule: RecurringSchedule;
    occurrenceDate: string;
    existingConfirmation?: RecurringOccurrenceRecord;
  } | null;
  setConfirmOcc: (v: null) => void;
  confirmCreateOccurrence: (
    schedule: RecurringSchedule,
    occurrenceDate: string,
    tx: Omit<Transaction, "id">,
  ) => Promise<void>;
  confirmLinkOccurrence: (
    schedule: RecurringSchedule,
    occurrenceDate: string,
    transactionId: string,
    existingConfirmationId?: string,
  ) => Promise<void>;
  modal: EditorModalState;
  setModal: (v: EditorModalState) => void;
  restoreBackup: (backup: FuloosBackup, mode: RestoreMode) => Promise<void>;
  security?: ReactNode;
}) {
  const [savedGroup, setSavedGroup] = useState<{ items: UnparsedSmsItem[]; link: SmsAccountLink } | null>(null);
  useEffect(() => { if (!smsAutoCaptureOpen) setSavedGroup(null); }, [smsAutoCaptureOpen]);
  return (
    <>
      {settingsOpen && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          onOpenRules={() => {
            setSettingsOpen(false);
            setRulesOpen(true);
          }}
          onOpenCaptureAlerts={() => {
            setSettingsOpen(false);
            setCaptureAlertsOpen(true);
          }}
          onOpenSmsAutoCapture={() => {
            setSettingsOpen(false);
            setSmsAutoCaptureOpen(true);
          }}
          onOpenUnparsedSms={
            setUnparsedSmsOpen
              ? () => {
                  setSettingsOpen(false);
                  setUnparsedSmsOpen(true);
                }
              : undefined
          }
          onRunInboxDryRun={onRunInboxDryRun}
          pendingAlertCount={pendingAlertCount}
          unparsedSmsCount={unparsedSmsItems.length}
          linkedSmsCount={smsLinks.length}
          userSettings={ledger.user_settings}
          onSaveUserSettings={onSaveUserSettings}
          security={security}
          smsSection={smsSettingsSection}
          notifications={
            <NotificationSettings
              demo={demo}
              userEmail={session?.user.email}
              busy={busy}
              onLoadPrefs={
                !demo && backend
                  ? () => backend!.loadNotificationPrefs()
                  : undefined
              }
              onSavePrefs={
                !demo && backend
                  ? (p) => backend!.saveNotificationPrefs(p)
                  : undefined
              }
              onSendTestEmail={
                !demo && backend
                  ? () => backend!.sendTestNotificationEmail()
                  : undefined
              }
              onLoadPushSubscriptions={
                !demo && backend
                  ? () => backend!.loadPushSubscriptions()
                  : undefined
              }
              onSavePushSubscription={
                !demo && backend
                  ? (sub) => backend!.savePushSubscription(sub)
                  : undefined
              }
              onDeletePushSubscription={
                !demo && backend
                  ? (id) => backend!.deletePushSubscription(id)
                  : undefined
              }
              onSendTestPush={
                !demo && backend
                  ? () => backend!.sendTestPushNotification()
                  : undefined
              }
            />
          }
          household={
            <HouseholdSettings
              demo={demo}
              userId={session?.user.id}
              userEmail={session?.user.email}
              accounts={ledger.accounts}
              budgets={ledger.budgets ?? []}
              categories={ledger.categories}
              busy={busy}
              onLoadHouseholds={
                !demo && backend ? () => backend!.loadHouseholds() : undefined
              }
              onCreateHousehold={
                !demo && backend
                  ? (name) => backend!.createHousehold(name)
                  : undefined
              }
              onCreateInvite={
                !demo && backend
                  ? (householdId, role) =>
                      backend!.createHouseholdInvite(householdId, role)
                  : undefined
              }
              onJoinHousehold={
                !demo && backend
                  ? (code) => backend!.joinHouseholdByCode(code)
                  : undefined
              }
              onLeaveHousehold={
                !demo && backend
                  ? (householdId) => backend!.leaveHousehold(householdId)
                  : undefined
              }
              onRemoveMember={
                !demo && backend
                  ? (memberId) => backend!.removeHouseholdMember(memberId)
                  : undefined
              }
              onToggleCategoryShare={async (id, household_id) => {
                if (demo) {
                  setLedger({
                    ...ledger,
                    categories: ledger.categories.map((c) =>
                      c.id === id ? { ...c, household_id } : c,
                    ),
                  });
                  return;
                }
                if (!backend) return;
                await backend.save("categories", { household_id }, id);
                await load();
              }}
              onToggleAccountShare={async (accountId, householdId) => {
                if (demo) {
                  setLedger({
                    ...ledger,
                    accounts: ledger.accounts.map((a) =>
                      a.id === accountId
                        ? { ...a, household_id: householdId }
                        : a,
                    ),
                  });
                  return;
                }
                if (!backend) return;
                await backend.shareAccountWithHousehold(accountId, householdId);
                await load();
              }}
              onToggleBudgetShare={async (budgetId, householdId) => {
                if (demo) {
                  setLedger({
                    ...ledger,
                    budgets: (ledger.budgets ?? []).map((b) =>
                      b.id === budgetId
                        ? { ...b, household_id: householdId }
                        : b,
                    ),
                  });
                  return;
                }
                if (!backend) return;
                await backend.shareBudgetWithHousehold(budgetId, householdId);
                await load();
              }}
              onReloadLedger={!demo && backend ? load : undefined}
            />
          }
          dataBackup={
            <DataBackup
              ledger={ledger}
              demo={demo}
              presetStore={presetStore}
              busy={busy}
              onRestore={restoreBackup}
            />
          }
          onDeleteAccount={
            !demo && session
              ? () => {
                  setSettingsOpen(false);
                  setDeleteOpen(true);
                }
              : undefined
          }
        />
      )}
      {deleteOpen && backend && session && (
        <DeleteAccountDialog
          email={session.user.email}
          onClose={() => setDeleteOpen(false)}
          onDelete={async (progress) => {
            try {
              await backend!.deleteAccount(progress);
            } catch (e) {
              void load();
              throw e;
            }
            setDeleteOpen(false);
            setLedger(emptyLedger);
          }}
        />
      )}
      {accountToDelete && (
        <DeleteMoneyAccountDialog
          account={accountToDelete}
          plan={planAccountDeletion(ledger, accountToDelete.id)}
          onClose={() => setAccountToDelete(null)}
          onDelete={() => deleteMoneyAccount(accountToDelete)}
        />
      )}
      {categoriesToDelete && (
        <DeleteCategoriesDialog
          categories={ledger.categories.filter((c) =>
            categoriesToDelete.includes(c.id),
          )}
          plan={planCategoryDeletion(ledger, categoriesToDelete)}
          remaining={ledger.categories.filter(
            (c) => !categoriesToDelete.includes(c.id),
          )}
          onClose={() => setCategoriesToDelete(null)}
          onDelete={(target) => deleteCategories(categoriesToDelete, target)}
        />
      )}
      {transactionsToDelete && (
        <DeleteTransactionsDialog
          transactions={ledger.transactions
            .filter((t) => transactionsToDelete.includes(t.id))
            .sort((a, b) => b.date.localeCompare(a.date))}
          plan={planTransactionDeletion(ledger, transactionsToDelete)}
          accounts={ledger.accounts}
          categories={ledger.categories}
          hidden={hidden}
          onClose={() => setTransactionsToDelete(null)}
          onDelete={() => deleteTransactions(transactionsToDelete)}
        />
      )}
      {bulkItems && (
        <BulkEdit
          items={bulkItems}
          ledger={ledger}
          onClose={() => {
            if (!busy) setBulkItems(null);
          }}
          onApply={bulkUpdate}
        />
      )}
      {importOpen && (
        <Suspense fallback={null}>
          <CsvImport
            ledger={ledger}
            onClose={() => setImportOpen(false)}
            onImport={(rows, progress, paired) =>
              importTransactions(
                rows,
                progress,
                "CSV import:",
                undefined,
                paired,
              )
            }
            onCreateCategories={createCategories}
            presetStore={presetStore}
            onCreateCategory={async (value) => {
              await save("categories", value);
            }}
          />
        </Suspense>
      )}
      {smsOpen && (
        <Suspense fallback={null}>
          <SmsImport
            ledger={ledger}
            owner={demo ? "demo" : (session?.user.id ?? "anonymous")}
            learning={learningStore}
            onClose={() => setSmsOpen(false)}
            onImport={(rows, progress, onSaved) =>
              importTransactions(rows, progress, "SMS import:", onSaved)
            }
          />
        </Suspense>
      )}
      {pdfOpen && (
        <Suspense fallback={null}>
          <PdfImport
            ledger={ledger}
            onClose={() => setPdfOpen(false)}
            onImport={(rows, progress, paired) =>
              importTransactions(
                rows,
                progress,
                "PDF import:",
                undefined,
                paired,
              )
            }
          />
        </Suspense>
      )}
      {captureAlertsOpen && (
        <Suspense fallback={null}>
          <CaptureAlertsModal
            demo={demo}
            pbUrl={backend?.url ?? ""}
            backendKind={backend?.kind}
            ledger={ledger}
            owner={demo ? "demo" : (session?.user.id ?? "anonymous")}
            learning={learningStore}
            onClose={() => setCaptureAlertsOpen(false)}
            onImportAlert={onImportCapturedAlert}
            onDismissAlert={onDismissCapturedAlert}
            onAddAlert={onAddCapturedAlert}
            onTeachFromCorrection={
              setTeachSmsTarget ? (target) => setTeachSmsTarget(target) : undefined
            }
            onLoadToken={
              !demo && backend ? () => backend!.loadCaptureToken() : undefined
            }
            onRotateToken={
              !demo && backend ? () => backend!.rotateCaptureToken() : undefined
            }
            onUpdateTokenSettings={
              !demo && backend
                ? (id, patch) => backend!.updateCaptureTokenSettings(id, patch)
                : undefined
            }
          />
        </Suspense>
      )}
      {smsAutoCaptureOpen && (
        <Suspense fallback={null}>
          <SmsAutoCaptureModal
            demo={demo}
            ledger={ledger}
            owner={demo ? "demo" : (session?.user.id ?? "anonymous")}
            learning={learningStore}
            links={smsLinks}
            learnedTemplates={learnedTemplates}
            backendKind={demo ? "supabase" : (backend?.kind ?? "supabase")}
            savedGroup={savedGroup}
            initialAccountId={smsAutoCaptureAccountId}
            entryAction={smsLinkAction}
            onLinksChange={onSmsLinksChange}
            onImportTransactions={(rows, progress, source, onSaved) =>
              importTransactions(rows, progress, source, onSaved, [], true)
            }
            onStageToInbox={onStageToInbox}
            onOpenTriageInbox={onOpenTriageInbox}
            smsOwnerKey={smsOwnerKey}
            onTeach={setTeachSmsTarget}
            onUnparsedAdded={onUnparsedAdded}
            onOpenCaptureAlerts={() => setCaptureAlertsOpen(true)}
            onClose={() => { setSavedGroup(null); setSmsAutoCaptureOpen(false); }}
          />
        </Suspense>
      )}
      {recurringModal && (
        <RecurringEditorModal
          item={recurringModal.item}
          initialDraft={recurringModal.initialDraft}
          ledger={ledger}
          concealed={concealed}
          busy={busy}
          onClose={() => {
            if (!busy) setRecurringModal(null);
          }}
          onSave={saveRecurring}
          onUnlinkOccurrence={(occurrenceId) =>
            void unlinkOccurrence(occurrenceId)
          }
        />
      )}
      {budgetModal && (
        <BudgetEditorModal
          ledger={ledger}
          item={budgetModal.item}
          draft={budgetModal.draft}
          busy={busy}
          onClose={() => {
            if (!busy) setBudgetModal(null);
          }}
          onSave={saveBudget}
        />
      )}
      {confirmOcc && (
        <ConfirmOccurrenceModal
          schedule={confirmOcc.schedule}
          occurrenceDate={confirmOcc.occurrenceDate}
          existingConfirmation={confirmOcc.existingConfirmation}
          ledger={ledger}
          busy={busy}
          onClose={() => {
            if (!busy) setConfirmOcc(null);
          }}
          onConfirmCreate={confirmCreateOccurrence}
          onConfirmLink={confirmLinkOccurrence}
        />
      )}
      {modal && (
        <Editor
          modal={modal}
          ledger={ledger}
          busy={busy}
          demo={demo}
          onLoadReceiptUrl={
            !demo && backend
              ? (txId, filename) => backend!.getReceiptBlobUrl(txId, filename)
              : undefined
          }
          onClose={() => {
            if (!busy) setModal(null);
          }}
          save={save}
          onUnlinkOccurrence={(occurrenceId) =>
            void unlinkOccurrence(occurrenceId)
          }
        />
      )}
      {rulesOpen && (
        <RulesManagerModal
          ledger={ledger}
          busy={busy}
          onClose={() => {
            if (!busy) setRulesOpen(false);
          }}
          onSaveRule={saveRule}
          onDeleteRule={deleteRule}
        />
      )}
      {confirmAmountsOpen && onConfirmForeignAmount && setConfirmAmountsOpen && (
        <ConfirmAmountsModal
          ledger={ledger}
          busy={busy}
          initialTxId={confirmAmountsTxId}
          onConfirm={onConfirmForeignAmount}
          onClose={() => {
            if (!busy) setConfirmAmountsOpen(false);
          }}
        />
      )}
      {unparsedSmsOpen && setUnparsedSmsOpen && onDismissUnparsedSms && (
        <UnparsedSmsModal
          items={unparsedSmsItems}
          busy={busy}
          onDismiss={onDismissUnparsedSms}
          onDismissMany={onDismissUnparsedMany}
          reviewAction={items => smsLinks.filter(link => link.enabled &&
            link.senders.some(sender => normalizeSender(sender) === normalizeSender(items[0].sender)))
            .map(link => <button type="button" className="secondary compact-btn" key={link.id}
              disabled={busy} onClick={() => { setUnparsedSmsOpen(false); setSavedGroup({ items, link }); setSmsAutoCaptureOpen(true); }}>
              Review for {ledger.accounts.find(a => a.id === link.account_id)?.name ?? link.senders[0]}
            </button>)}
          onTeach={onTeachUnparsedSms}
          onUploadEncryptedClusters={onUploadEncryptedClusters}
          onClose={() => {
            if (!busy) setUnparsedSmsOpen(false);
          }}
        />
      )}
      {teachSmsTarget && setTeachSmsTarget && onSaveLearnedTemplate && (
        <TeachSmsModal
          target={teachSmsTarget}
          links={smsLinks}
          fallbackCurrency={accountCurrency(ledger.accounts[0])}
          accounts={ledger.accounts.filter(account => account.id === teachSmsTarget.accountId || smsLinks.some(link =>
            link.enabled && link.account_id === account.id && link.senders.some(sender => normalizeSender(sender) === normalizeSender(teachSmsTarget.sender))))}
          busy={busy}
          onSave={onSaveLearnedTemplate}
          onClose={() => {
            if (!busy) setTeachSmsTarget(null);
          }}
        />
      )}
    </>
  );
}
