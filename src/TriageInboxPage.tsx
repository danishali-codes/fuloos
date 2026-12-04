import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  GraduationCap,
  Inbox,
  KeyRound,
  Layers,
  List,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Unlock,
  Upload,
} from "lucide-react";
import {
  suggestTransferAccountsForAlert,
  suggestTransferAccountsForTransaction,
} from "./captureAlerts";
import type { ImportTransaction } from "./csv";
import {
  accountCurrency,
  errorMessage,
  money,
  type CapturedAlert,
  type EncryptedSmsClusterRecord,
  type Kind,
  type Ledger,
  type Transaction,
  type TransactionRule,
} from "./domain";
import { translateText as uiText } from "./i18n";
import {
  buildPersonalModel,
  makeExample,
  suggestCategory,
  type LearningExample,
  type LearningSettings,
} from "./ledger/learning";
import type { LearningStore } from "./ledger/learningStore";
import { loadLedgerModel, type ModelState } from "./ledger/loader";
import { loadMap } from "./ledger/mapping";
import type { UnparsedSmsItem } from "./mobile/platformBridge";
import { clusterUnparsedSms, type UnparsedSmsCluster } from "./sms/cluster";
import {
  decryptClusterPayload,
  encryptClusterPayload,
  generatePairingPassphrase,
  type EncryptedClusterPayload,
} from "./sms/e2eCrypto";
import type { TeachSmsTarget } from "./TeachSmsModal";
import {
  buildImportTransactionsForStagedGroup,
  findHighConfidenceStagedGroups,
  groupStagedAlertsByMerchant,
  groupUncategorisedTransactionsByMerchant,
  type StagedMerchantGroup,
  type UncategorisedMerchantGroup,
} from "./triageInbox";

type TriageTab = "staged" | "uncategorised" | "unparsed";

export function TriageInboxPage({
  ledger,
  owner,
  learning,
  busy = false,
  concealed,
  unparsedItems = [],
  encryptedClusters = [],
  onApproveStagedGroup,
  onDismissStagedAlerts,
  onImportAllStagedUncategorised,
  onCategoriseLedgerGroup,
  onConvertLedgerGroupToTransfer,
  onSaveRule,
  onTeachSms,
  onDismissUnparsedItems,
  onUploadEncryptedClusters,
  onDeleteEncryptedCluster,
  onOpenSmsAutoCapture,
}: {
  ledger: Ledger;
  owner: string;
  learning: LearningStore;
  busy?: boolean;
  concealed: (v: number, currency?: string) => string;
  unparsedItems?: UnparsedSmsItem[];
  encryptedClusters?: EncryptedSmsClusterRecord[];
  onApproveStagedGroup: (
    alerts: CapturedAlert[],
    transactions: ImportTransaction[],
  ) => Promise<void>;
  onDismissStagedAlerts: (alertIds: string[]) => Promise<void>;
  onImportAllStagedUncategorised: (
    alerts: CapturedAlert[],
    transactions: ImportTransaction[],
  ) => Promise<void>;
  onCategoriseLedgerGroup: (
    txIds: string[],
    categoryId: string,
  ) => Promise<void>;
  onConvertLedgerGroupToTransfer?: (
    txIds: string[],
    fromAccountId: string,
    toAccountId: string,
  ) => Promise<void>;
  onSaveRule?: (rule: Omit<TransactionRule, "id">) => Promise<void>;
  onTeachSms?: (
    target: TeachSmsTarget,
    meta?: { encryptedClusterId?: string },
  ) => void;
  onDismissUnparsedItems?: (items: UnparsedSmsItem[]) => Promise<void>;
  onUploadEncryptedClusters?: (
    clusters: Omit<EncryptedSmsClusterRecord, "id">[],
  ) => Promise<void>;
  onDeleteEncryptedCluster?: (id: string) => Promise<void>;
  onOpenSmsAutoCapture?: () => void;
}) {
  const [tab, setTab] = useState<TriageTab>("staged");
  const [viewMode, setViewMode] = useState<"grouped" | "individual">("grouped");
  const [search, setSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [categoryOverrides, setCategoryOverrides] = useState<
    Record<string, string>
  >({});
  const [typeOverrides, setTypeOverrides] = useState<Record<string, Kind>>({});
  const [transferOverrides, setTransferOverrides] = useState<
    Record<string, { fromAccountId?: string; toAccountId?: string }>
  >({});
  const [saveRuleFlags, setSaveRuleFlags] = useState<Record<string, boolean>>(
    {},
  );
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [workingKey, setWorkingKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // E2E encrypted cluster unlock (passphrase held ONLY in component memory)
  const [unlockPassphrase, setUnlockPassphrase] = useState("");
  const [decryptedById, setDecryptedById] = useState<
    Record<string, EncryptedClusterPayload>
  >({});
  const [decryptError, setDecryptError] = useState("");

  // Opt-in local -> E2E upload panel
  const [encryptPanelOpen, setEncryptPanelOpen] = useState(false);
  const [uploadPassphrase, setUploadPassphrase] = useState(() =>
    generatePairingPassphrase(),
  );
  const [copiedPass, setCopiedPass] = useState(false);

  // Personal learning model for live re-scoring as groups are approved
  const [modelState, setModelState] = useState<ModelState>({
    status: "loading",
  });
  const [learnSettings, setLearnSettings] = useState<LearningSettings | null>(
    null,
  );
  const [learnExamples, setLearnExamples] = useState<LearningExample[]>([]);
  const [catMap, setCatMap] = useState(
    () => loadMap(owner, ledger.categories).map,
  );

  const categoryIds = useMemo(
    () => new Set(ledger.categories.map((c) => c.id)),
    [ledger.categories],
  );
  const accountById = useMemo(
    () => new Map(ledger.accounts.map((a) => [a.id, a])),
    [ledger.accounts],
  );

  useEffect(() => {
    let live = true;
    void loadLedgerModel().then((s) => live && setModelState(s));
    void learning
      .load(categoryIds)
      .then((data) => {
        if (!live) return;
        setLearnSettings(data.settings);
        setLearnExamples(data.examples);
        if (data.storedMap) setCatMap((m) => ({ ...m, ...data.storedMap }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [learning, categoryIds]);

  const model = modelState.status === "ready" ? modelState.model : null;
  const personal = useMemo(
    () =>
      learnExamples.length
        ? buildPersonalModel(learnExamples, model, catMap, categoryIds)
        : null,
    [learnExamples, model, catMap, categoryIds],
  );
  const suggest = useMemo(
    () => (merchant: string | null, amountAed: number) =>
      suggestCategory(personal, model, catMap, merchant, amountAed),
    [personal, model, catMap],
  );

  const allStagedGroups = useMemo(
    () => groupStagedAlertsByMerchant(ledger.captured_alerts, ledger, suggest),
    [ledger, suggest],
  );
  const allUncatGroups = useMemo(
    () =>
      groupUncategorisedTransactionsByMerchant(
        ledger.transactions,
        ledger,
        suggest,
      ),
    [ledger, suggest],
  );
  const localClusters = useMemo(
    () => clusterUnparsedSms(unparsedItems),
    [unparsedItems],
  );

  const totalStagedCount = useMemo(
    () => allStagedGroups.reduce((s, g) => s + g.count, 0),
    [allStagedGroups],
  );
  const totalUncatCount = useMemo(
    () => allUncatGroups.reduce((s, g) => s + g.count, 0),
    [allUncatGroups],
  );
  const totalUnparsedClusterCount =
    localClusters.length + encryptedClusters.length;

  // Auto-switch to Uncategorised if Staged Inbox is empty on initial view
  useEffect(() => {
    if (
      tab === "staged" &&
      totalStagedCount === 0 &&
      totalUncatCount > 0 &&
      !statusMsg
    ) {
      setTab("uncategorised");
    }
  }, [totalStagedCount, totalUncatCount]);

  const filteredStagedGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allStagedGroups.filter((g) => {
      if (accountFilter && !g.accountIds.includes(accountFilter)) return false;
      if (q && !g.label.toLowerCase().includes(q) && !g.key.includes(q)) {
        return false;
      }
      return true;
    });
  }, [allStagedGroups, search, accountFilter]);

  const filteredUncatGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allUncatGroups.filter((g) => {
      if (accountFilter && !g.accountIds.includes(accountFilter)) return false;
      if (q && !g.label.toLowerCase().includes(q) && !g.key.includes(q)) {
        return false;
      }
      return true;
    });
  }, [allUncatGroups, search, accountFilter]);

  const highConfGroups = useMemo(
    () => findHighConfidenceStagedGroups(filteredStagedGroups, 0.85),
    [filteredStagedGroups],
  );
  const highConfTxCount = useMemo(
    () => highConfGroups.reduce((s, g) => s + g.count, 0),
    [highConfGroups],
  );

  function toggleExpand(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function recordLearningForMerchant(
    label: string,
    avgMinor: number,
    categoryId: string,
    suggestedId: string | null,
  ) {
    const ex = makeExample({
      merchant: label,
      payee: label,
      amount: avgMinor,
      category_id: categoryId,
      source: "sms",
      suggested_category_id: suggestedId,
      model_version:
        modelState.status === "ready" ? modelState.model.meta.version : "rules",
    });
    if (!ex) return;
    setLearnExamples((prev) => [...prev, ex]);
    if (learnSettings?.learn_consent) {
      void learning.addExamples([ex]).catch(() => {});
    }
  }

  async function maybeSaveRule(merchantLabel: string, categoryId: string) {
    if (!onSaveRule || !merchantLabel.trim() || !categoryId) return;
    await onSaveRule({
      name: `Auto: ${merchantLabel.trim()}`,
      enabled: true,
      priority: 100,
      match_field: "payee",
      match_type: "contains",
      pattern: merchantLabel.trim(),
      set_category_id: categoryId,
    });
  }

  function effectiveStagedType(group: StagedMerchantGroup): Kind {
    const override = typeOverrides[group.key];
    if (override) return override;
    if (group.likelyTransfer && ledger.accounts.length >= 2) return "transfer";
    return group.type === "income" ? "income" : "expense";
  }

  function resolvedTransferAccountsForStaged(group: StagedMerchantGroup): {
    fromAccountId: string;
    toAccountId: string;
  } {
    const sample = group.alerts[0];
    const defaults = sample
      ? suggestTransferAccountsForAlert(sample, ledger)
      : {
          fromAccountId: ledger.accounts[0]?.id ?? "",
          toAccountId: ledger.accounts[1]?.id ?? "",
        };
    const override = transferOverrides[group.key];
    return {
      fromAccountId: override?.fromAccountId ?? defaults.fromAccountId,
      toAccountId: override?.toAccountId ?? defaults.toAccountId,
    };
  }

  function effectiveUncatType(group: UncategorisedMerchantGroup): Kind {
    const uKey = `uncat:${group.key}`;
    const override = typeOverrides[uKey];
    if (override) return override;
    if (group.likelyTransfer && ledger.accounts.length >= 2) return "transfer";
    return group.type === "income" ? "income" : "expense";
  }

  function resolvedTransferAccountsForUncat(
    group: UncategorisedMerchantGroup,
  ): { fromAccountId: string; toAccountId: string } {
    const sample = group.transactions[0];
    const defaults = sample
      ? suggestTransferAccountsForTransaction(sample, ledger)
      : {
          fromAccountId: ledger.accounts[0]?.id ?? "",
          toAccountId: ledger.accounts[1]?.id ?? "",
        };
    const override = transferOverrides[`uncat:${group.key}`];
    return {
      fromAccountId: override?.fromAccountId ?? defaults.fromAccountId,
      toAccountId: override?.toAccountId ?? defaults.toAccountId,
    };
  }

  async function handleApproveGroup(group: StagedMerchantGroup) {
    const effectiveType = effectiveStagedType(group);
    const chosenCategory =
      effectiveType === "expense"
        ? (categoryOverrides[group.key] ?? group.suggestedCategoryId ?? null)
        : null;
    const transferPair =
      effectiveType === "transfer"
        ? resolvedTransferAccountsForStaged(group)
        : null;

    if (
      transferPair &&
      (!transferPair.fromAccountId ||
        !transferPair.toAccountId ||
        transferPair.fromAccountId === transferPair.toAccountId)
    ) {
      setErrorMsg("Choose two different accounts for a transfer.");
      return;
    }

    setWorkingKey(group.key);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const txs = buildImportTransactionsForStagedGroup(
        group,
        ledger,
        {
          categoryId: chosenCategory,
          typeOverride: effectiveType,
          ...(transferPair
            ? {
                fromAccountId: transferPair.fromAccountId,
                toAccountId: transferPair.toAccountId,
              }
            : {}),
        },
        suggest,
      );
      await onApproveStagedGroup(group.alerts, txs);

      if (effectiveType === "expense" && chosenCategory) {
        recordLearningForMerchant(
          group.label,
          Math.round(group.totalMinor / Math.max(1, group.count)),
          chosenCategory,
          group.suggestedCategoryId,
        );
        if (saveRuleFlags[group.key]) {
          await maybeSaveRule(group.label, chosenCategory);
        }
      }
      setStatusMsg(
        effectiveType === "transfer"
          ? `Recorded ${group.count} ${group.count === 1 ? "transfer" : "transfers"} for ${group.label}.`
          : `Approved ${group.count} ${group.count === 1 ? "transaction" : "transactions"} for ${group.label}.`,
      );
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setWorkingKey(null);
    }
  }

  async function handleApproveHighConfidence() {
    if (!highConfGroups.length) return;
    setWorkingKey("__high_conf__");
    setErrorMsg("");
    setStatusMsg("");
    try {
      const allAlerts: CapturedAlert[] = [];
      const allTxs: ImportTransaction[] = [];
      for (const g of highConfGroups) {
        const effectiveType = effectiveStagedType(g);
        const catId =
          effectiveType === "expense"
            ? (categoryOverrides[g.key] ?? g.suggestedCategoryId ?? null)
            : null;
        const transferPair =
          effectiveType === "transfer"
            ? resolvedTransferAccountsForStaged(g)
            : null;
        const txs = buildImportTransactionsForStagedGroup(
          g,
          ledger,
          {
            categoryId: catId,
            typeOverride: effectiveType,
            ...(transferPair
              ? {
                  fromAccountId: transferPair.fromAccountId,
                  toAccountId: transferPair.toAccountId,
                }
              : {}),
          },
          suggest,
        );
        allAlerts.push(...g.alerts);
        allTxs.push(...txs);
      }
      await onApproveStagedGroup(allAlerts, allTxs);
      setStatusMsg(
        `Approved ${allTxs.length} high-confidence transactions across ${highConfGroups.length} merchants.`,
      );
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setWorkingKey(null);
    }
  }

  async function handleImportAllUncategorised() {
    if (!filteredStagedGroups.length) return;
    setWorkingKey("__import_uncat__");
    setErrorMsg("");
    setStatusMsg("");
    try {
      const allAlerts: CapturedAlert[] = [];
      const allTxs: ImportTransaction[] = [];
      for (const g of filteredStagedGroups) {
        const txs = buildImportTransactionsForStagedGroup(
          g,
          ledger,
          { categoryId: null },
          suggest,
        );
        allAlerts.push(...g.alerts);
        allTxs.push(...txs);
      }
      await onImportAllStagedUncategorised(allAlerts, allTxs);
      setStatusMsg(
        `Imported ${allTxs.length} transactions as Uncategorised. You can categorise them anytime under the Uncategorised tab.`,
      );
      setTab("uncategorised");
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setWorkingKey(null);
    }
  }

  async function handleDismissGroup(group: StagedMerchantGroup) {
    setWorkingKey(group.key);
    setErrorMsg("");
    try {
      await onDismissStagedAlerts(group.alerts.map((a) => a.id));
      setStatusMsg(
        `Dismissed ${group.count} staged ${group.count === 1 ? "alert" : "alerts"} for ${group.label}.`,
      );
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setWorkingKey(null);
    }
  }

  async function handleCategoriseUncatGroup(group: UncategorisedMerchantGroup) {
    const uKey = `uncat:${group.key}`;
    const effectiveType = effectiveUncatType(group);
    if (effectiveType === "transfer" && onConvertLedgerGroupToTransfer) {
      const pair = resolvedTransferAccountsForUncat(group);
      if (
        !pair.fromAccountId ||
        !pair.toAccountId ||
        pair.fromAccountId === pair.toAccountId
      ) {
        setErrorMsg("Choose two different accounts for a transfer.");
        return;
      }
      setWorkingKey(uKey);
      setErrorMsg("");
      setStatusMsg("");
      try {
        await onConvertLedgerGroupToTransfer(
          group.transactions.map((t) => t.id),
          pair.fromAccountId,
          pair.toAccountId,
        );
        setStatusMsg(
          `Converted ${group.count} ${group.count === 1 ? "transaction" : "transactions"} for ${group.label} to transfer.`,
        );
      } catch (e) {
        setErrorMsg(errorMessage(e));
      } finally {
        setWorkingKey(null);
      }
      return;
    }

    const chosenCategory =
      categoryOverrides[uKey] ?? group.suggestedCategoryId;
    if (!chosenCategory) {
      setErrorMsg(`Pick a category for ${group.label} first.`);
      return;
    }
    setWorkingKey(uKey);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await onCategoriseLedgerGroup(
        group.transactions.map((t) => t.id),
        chosenCategory,
      );
      recordLearningForMerchant(
        group.label,
        Math.round(group.totalMinor / Math.max(1, group.count)),
        chosenCategory,
        group.suggestedCategoryId,
      );
      if (saveRuleFlags[uKey]) {
        await maybeSaveRule(group.label, chosenCategory);
      }
      setStatusMsg(
        `Categorised ${group.count} ${group.count === 1 ? "transaction" : "transactions"} for ${group.label}.`,
      );
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setWorkingKey(null);
    }
  }

  async function handleUnlockEncryptedClusters() {
    if (!unlockPassphrase.trim()) {
      setDecryptError("Enter your pairing passphrase first.");
      return;
    }
    setDecryptError("");
    const nextDecrypted: Record<string, EncryptedClusterPayload> = {
      ...decryptedById,
    };
    let unlocked = 0;
    let failed = 0;
    for (const rec of encryptedClusters) {
      if (nextDecrypted[rec.id]) {
        unlocked++;
        continue;
      }
      try {
        nextDecrypted[rec.id] = await decryptClusterPayload(
          {
            salt_b64: rec.salt_b64,
            iv_b64: rec.iv_b64,
            ciphertext_b64: rec.ciphertext_b64,
          },
          unlockPassphrase,
        );
        unlocked++;
      } catch {
        failed++;
      }
    }
    setDecryptedById(nextDecrypted);
    if (unlocked === 0 && failed > 0) {
      setDecryptError(
        "Passphrase didn't match any encrypted clusters. Check spelling and try again.",
      );
    } else if (unlocked > 0) {
      setStatusMsg(
        `Unlocked ${unlocked} encrypted ${unlocked === 1 ? "format" : "formats"} locally in memory.`,
      );
    }
  }

  async function handleEncryptAndUploadLocalClusters() {
    if (!onUploadEncryptedClusters || !localClusters.length) return;
    setWorkingKey("__e2e_upload__");
    setErrorMsg("");
    setStatusMsg("");
    try {
      const envelopes: Omit<EncryptedSmsClusterRecord, "id">[] = [];
      for (const c of localClusters) {
        const payload: EncryptedClusterPayload = {
          v: 1,
          sender: c.sender_display,
          sender_norm: c.sender_norm,
          cluster_hash: c.cluster_hash,
          count: c.count,
          newest_received_at: c.newest_received_at,
          sample_bodies: c.sample_bodies,
        };
        const enc = await encryptClusterPayload(payload, uploadPassphrase);
        envelopes.push({
          cluster_hash: c.cluster_hash,
          sender_norm: c.sender_norm,
          message_count: c.count,
          ...enc,
        });
      }
      await onUploadEncryptedClusters(envelopes);
      setStatusMsg(
        `Encrypted ${envelopes.length} unparsed ${envelopes.length === 1 ? "format" : "formats"} and synced ciphertext for desktop teaching. Enter the pairing passphrase on desktop to unlock.`,
      );
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setWorkingKey(null);
    }
  }

  // Desktop keyboard shortcuts (j / k / Enter / x) on grouped Staged Inbox
  useEffect(() => {
    if (tab !== "staged" || viewMode !== "grouped") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!filteredStagedGroups.length) return;

      if (e.key === "j") {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(filteredStagedGroups.length - 1, i + 1));
      } else if (e.key === "k") {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter") {
        const g = filteredStagedGroups[focusedIndex];
        if (g && !workingKey && !busy) {
          e.preventDefault();
          void handleApproveGroup(g);
        }
      } else if (e.key === "x") {
        const g = filteredStagedGroups[focusedIndex];
        if (g && !workingKey && !busy) {
          e.preventDefault();
          void handleDismissGroup(g);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, viewMode, filteredStagedGroups, focusedIndex, workingKey, busy]);

  function renderClusterCard(
    cluster: UnparsedSmsCluster<UnparsedSmsItem>,
    idx: number,
  ) {
    const first = cluster.items[0];
    return (
      <div
        key={cluster.cluster_hash || idx}
        className="card"
        style={{
          padding: "14px 16px",
          display: "grid",
          gap: "10px",
          border: "1px solid var(--border)",
          borderRadius: "12px",
          background: "var(--surface)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <strong>{cluster.sender_display}</strong>
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: "999px",
                background: "var(--bg)",
                border: "1px solid var(--border)",
              }}
            >
              {cluster.count} {cluster.count === 1 ? uiText("message") : uiText("messages")}
            </span>
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            {uiText("Stored on this device")}
          </span>
        </div>
        {cluster.sample_bodies.map((sample, sIdx) => (
          <p
            key={sIdx}
            style={{
              margin: 0,
              fontSize: "0.84rem",
              lineHeight: 1.45,
              padding: "8px 10px",
              borderRadius: "8px",
              background: "var(--bg)",
              fontFamily: "var(--font-mono, ui-monospace, monospace)",
              wordBreak: "break-word",
            }}
          >
            {sample}
          </p>
        ))}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
          {onDismissUnparsedItems && (
            <button
              type="button"
              className="secondary compact-btn"
              disabled={busy || Boolean(workingKey)}
              onClick={() => void onDismissUnparsedItems(cluster.items)}
            >
              <Trash2 size={14} /> {uiText("Dismiss")} ({cluster.count})
            </button>
          )}
          {onTeachSms && first && (
            <button
              type="button"
              className="primary compact-btn"
              disabled={busy || Boolean(workingKey)}
              onClick={() =>
                onTeachSms({
                  samples: cluster.items,
                  id: first.id,
                  sender: first.sender,
                  body: first.body,
                  received_at: first.received_at,
                  sms_hash: first.sms_hash,
                })
              }
            >
              <GraduationCap size={15} /> {uiText("Teach Fuloos")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const isBusy = busy || Boolean(workingKey);

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {/* Top summary strip */}
      <div
        className="card"
        style={{
          padding: "16px 18px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          background: "var(--surface)",
        }}
      >
        <div style={{ display: "grid", gap: "4px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Inbox size={18} />
            <strong style={{ fontSize: "1.02rem" }}>
              {uiText("Import Triage Inbox")}
            </strong>
          </div>
          <span className="muted" style={{ fontSize: "0.86rem" }}>
            {uiText(
              "Sort scanned bank transactions at your own pace, grouped by merchant. Progress saves automatically on every action.",
            )}
          </span>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {onOpenSmsAutoCapture && (
            <button
              type="button"
              className="secondary compact-btn"
              onClick={onOpenSmsAutoCapture}
            >
              {uiText("Scan / Link SMS")}
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div
        style={{
          display: "flex",
          gap: "8px",
          flexWrap: "wrap",
          alignItems: "center",
          borderBottom: "1px solid var(--border)",
          paddingBottom: "10px",
        }}
      >
        <button
          type="button"
          className={tab === "staged" ? "primary compact-btn" : "secondary compact-btn"}
          onClick={() => setTab("staged")}
        >
          <Inbox size={14} /> {uiText("Staged Inbox")} ({totalStagedCount})
        </button>
        <button
          type="button"
          className={
            tab === "uncategorised"
              ? "primary compact-btn"
              : "secondary compact-btn"
          }
          onClick={() => setTab("uncategorised")}
        >
          <Tag size={14} /> {uiText("Uncategorised in Ledger")} ({totalUncatCount})
        </button>
        <button
          type="button"
          className={tab === "unparsed" ? "primary compact-btn" : "secondary compact-btn"}
          onClick={() => setTab("unparsed")}
        >
          <GraduationCap size={14} /> {uiText("Unparsed Formats")} (
          {totalUnparsedClusterCount})
        </button>
      </div>

      {errorMsg && (
        <div role="alert" className="notice" style={{ margin: 0 }}>
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          className="notice"
          style={{
            margin: 0,
            background: "rgba(16, 185, 129, 0.1)",
            borderColor: "rgba(16, 185, 129, 0.35)",
          }}
        >
          {statusMsg}
        </div>
      )}

      {/* TAB 1: STAGED INBOX */}
      {tab === "staged" && (
        <div style={{ display: "grid", gap: "12px" }}>
          {totalStagedCount === 0 ? (
            <div
              className="empty"
              style={{
                padding: "36px 20px",
                border: "1px dashed var(--border)",
                borderRadius: "14px",
              }}
            >
              <CheckCheck size={28} />
              <h3>{uiText("Staged inbox is clear")}</h3>
              <p className="muted">
                {uiText(
                  "Scan your bank SMSes on Android and tap “Send to Triage Inbox” to sort them comfortably here on desktop.",
                )}
              </p>
            </div>
          ) : (
            <>
              {/* Filter + Bulk Action Bar */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "10px",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    gap: "8px",
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      display: "inline-flex",
                      alignItems: "center",
                    }}
                  >
                    <Search
                      size={14}
                      style={{
                        position: "absolute",
                        left: "10px",
                        opacity: 0.6,
                        pointerEvents: "none",
                      }}
                    />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={uiText("Filter merchants…")}
                      style={{ paddingLeft: "30px", minWidth: "200px" }}
                    />
                  </div>
                  <select
                    value={accountFilter}
                    onChange={(e) => setAccountFilter(e.target.value)}
                    aria-label={uiText("Filter by account")}
                    style={{ width: "auto", minWidth: "150px" }}
                  >
                    <option value="">{uiText("All accounts")}</option>
                    {ledger.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: "inline-flex", gap: "4px" }}>
                    <button
                      type="button"
                      className={
                        viewMode === "grouped"
                          ? "primary compact-btn"
                          : "secondary compact-btn"
                      }
                      onClick={() => setViewMode("grouped")}
                    >
                      <Layers size={14} /> {uiText("By merchant")} (
                      {filteredStagedGroups.length})
                    </button>
                    <button
                      type="button"
                      className={
                        viewMode === "individual"
                          ? "primary compact-btn"
                          : "secondary compact-btn"
                      }
                      onClick={() => setViewMode("individual")}
                    >
                      <List size={14} /> {uiText("Individual")}
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {highConfGroups.length > 0 && (
                    <button
                      type="button"
                      className="primary compact-btn"
                      disabled={isBusy}
                      onClick={() => void handleApproveHighConfidence()}
                    >
                      <Sparkles size={14} />{" "}
                      {workingKey === "__high_conf__"
                        ? uiText("Approving…")
                        : `${uiText("Approve high-confidence")} (${highConfTxCount})`}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary compact-btn"
                    disabled={isBusy}
                    onClick={() => void handleImportAllUncategorised()}
                    title={uiText(
                      "Move all staged transactions straight into the ledger with no category so balances are live now",
                    )}
                  >
                    <Upload size={14} />{" "}
                    {workingKey === "__import_uncat__"
                      ? uiText("Importing…")
                      : uiText("Import all as Uncategorised")}
                  </button>
                </div>
              </div>

              <div
                className="muted"
                style={{ fontSize: "0.78rem", display: "flex", gap: "12px", flexWrap: "wrap" }}
              >
                <span>
                  {filteredStagedGroups.length}{" "}
                  {filteredStagedGroups.length === 1
                    ? uiText("merchant")
                    : uiText("merchants")}{" "}
                  ·{" "}
                  {filteredStagedGroups.reduce((s, g) => s + g.count, 0)}{" "}
                  {uiText("transactions")}
                </span>
                <span>
                  {uiText("Keyboard: j/k navigate · Enter approve · x dismiss")}
                </span>
              </div>

              {viewMode === "grouped" ? (
                <div style={{ display: "grid", gap: "10px" }}>
                  {filteredStagedGroups.map((group, idx) => {
                    const isExpanded = expandedKeys.has(group.key);
                    const isFocused = idx === focusedIndex;
                    const effectiveType = effectiveStagedType(group);
                    const chosenCat =
                      categoryOverrides[group.key] ??
                      group.suggestedCategoryId ??
                      "";
                    const transferPair =
                      effectiveType === "transfer"
                        ? resolvedTransferAccountsForStaged(group)
                        : null;
                    const transferInvalid =
                      effectiveType === "transfer" &&
                      (!transferPair?.fromAccountId ||
                        !transferPair?.toAccountId ||
                        transferPair.fromAccountId === transferPair.toAccountId);
                    const accNames = group.accountIds
                      .map((id) => accountById.get(id)?.name)
                      .filter(Boolean)
                      .join(", ");
                    const confPct = Math.round(group.confidence * 100);

                    return (
                      <div
                        key={group.key}
                        onClick={() => setFocusedIndex(idx)}
                        style={{
                          border: isFocused
                            ? "1.5px solid var(--accent, #059669)"
                            : "1px solid var(--border)",
                          borderRadius: "12px",
                          padding: "14px 16px",
                          background: "var(--surface)",
                          display: "grid",
                          gap: "10px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "10px",
                            flexWrap: "wrap",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={uiText("Expand transactions")}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpand(group.key);
                              }}
                            >
                              {isExpanded ? (
                                <ChevronDown size={16} />
                              ) : (
                                <ChevronRight size={16} />
                              )}
                            </button>
                            <strong style={{ fontSize: "0.96rem" }}>
                              {group.label}
                            </strong>
                            <span
                              style={{
                                fontSize: "0.75rem",
                                fontWeight: 700,
                                padding: "2px 8px",
                                borderRadius: "999px",
                                background: "var(--bg)",
                                border: "1px solid var(--border)",
                              }}
                            >
                              {group.count}{" "}
                              {group.count === 1 ? uiText("txn") : uiText("txns")}
                            </span>
                            {group.likelyTransfer && (
                              <span
                                style={{
                                  fontSize: "0.72rem",
                                  fontWeight: 600,
                                  padding: "2px 8px",
                                  borderRadius: "999px",
                                  background: "rgba(37, 99, 235, 0.12)",
                                  color: "#1d4ed8",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                              >
                                <ArrowLeftRight size={11} />
                                {uiText("Card payment / transfer")}
                              </span>
                            )}
                            {effectiveType !== "transfer" && confPct >= 85 && (
                              <span
                                style={{
                                  fontSize: "0.72rem",
                                  fontWeight: 600,
                                  padding: "2px 8px",
                                  borderRadius: "999px",
                                  background: "rgba(16, 185, 129, 0.14)",
                                  color: "#047857",
                                }}
                              >
                                {confPct}% {uiText("match")}
                              </span>
                            )}
                            {accNames && (
                              <span className="muted" style={{ fontSize: "0.78rem" }}>
                                {accNames}
                              </span>
                            )}
                          </div>

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                            }}
                          >
                            <span className="muted" style={{ fontSize: "0.78rem" }}>
                              {group.oldestDate === group.newestDate
                                ? group.newestDate
                                : `${group.oldestDate} → ${group.newestDate}`}
                            </span>
                            <strong
                              style={{
                                fontFamily: "var(--font-mono, ui-monospace, monospace)",
                                color:
                                  effectiveType === "income"
                                    ? "#047857"
                                    : effectiveType === "transfer"
                                      ? "#1d4ed8"
                                      : "var(--text)",
                              }}
                            >
                              {effectiveType === "income" ? "+" : ""}
                              {concealed(group.totalMinor, group.primaryCurrency)}
                            </strong>
                          </div>
                        </div>

                        {/* Action controls row */}
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "10px",
                            alignItems: "center",
                            justifyContent: "space-between",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              gap: "8px",
                              alignItems: "center",
                            }}
                          >
                            <select
                              value={effectiveType}
                              disabled={isBusy}
                              aria-label={`${uiText("Type for")} ${group.label}`}
                              onChange={(e) =>
                                setTypeOverrides((prev) => ({
                                  ...prev,
                                  [group.key]: e.target.value as Kind,
                                }))
                              }
                              style={{ width: "auto", minWidth: "118px" }}
                            >
                              <option value="expense">{uiText("Expense")}</option>
                              <option value="income">{uiText("Income")}</option>
                              <option
                                value="transfer"
                                disabled={ledger.accounts.length < 2}
                              >
                                {uiText("Transfer")}
                              </option>
                            </select>

                            {effectiveType === "transfer" && transferPair ? (
                              <div
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  flexWrap: "wrap",
                                }}
                              >
                                <select
                                  value={transferPair.fromAccountId}
                                  disabled={isBusy}
                                  aria-label={`${uiText("From account for")} ${group.label}`}
                                  onChange={(e) =>
                                    setTransferOverrides((prev) => ({
                                      ...prev,
                                      [group.key]: {
                                        ...prev[group.key],
                                        fromAccountId: e.target.value,
                                      },
                                    }))
                                  }
                                  style={{ width: "auto", minWidth: "150px" }}
                                >
                                  {ledger.accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {uiText("From:")} {a.name}
                                    </option>
                                  ))}
                                </select>
                                <span
                                  className="muted"
                                  style={{ fontWeight: 700 }}
                                  aria-hidden="true"
                                >
                                  →
                                </span>
                                <select
                                  value={transferPair.toAccountId}
                                  disabled={isBusy}
                                  aria-label={`${uiText("To account for")} ${group.label}`}
                                  onChange={(e) =>
                                    setTransferOverrides((prev) => ({
                                      ...prev,
                                      [group.key]: {
                                        ...prev[group.key],
                                        toAccountId: e.target.value,
                                      },
                                    }))
                                  }
                                  style={{ width: "auto", minWidth: "150px" }}
                                >
                                  {ledger.accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {uiText("To:")} {a.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : effectiveType === "expense" ? (
                              <select
                                value={chosenCat}
                                disabled={isBusy}
                                aria-label={`${uiText("Category for")} ${group.label}`}
                                onChange={(e) =>
                                  setCategoryOverrides((prev) => ({
                                    ...prev,
                                    [group.key]: e.target.value,
                                  }))
                                }
                                style={{ width: "auto", minWidth: "190px" }}
                              >
                                <option value="">
                                  {uiText("Uncategorised")}
                                </option>
                                {ledger.categories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.emoji ? `${c.emoji} ` : ""}
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span
                                style={{
                                  fontSize: "0.82rem",
                                  color: "#047857",
                                  fontWeight: 600,
                                }}
                              >
                                {uiText("Income (no category needed)")}
                              </span>
                            )}

                            {effectiveType === "expense" &&
                              chosenCat &&
                              onSaveRule && (
                                <label
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "6px",
                                    fontSize: "0.82rem",
                                    cursor: "pointer",
                                    whiteSpace: "nowrap",
                                    width: "auto",
                                    margin: 0,
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    style={{ width: "auto", margin: 0 }}
                                    checked={Boolean(saveRuleFlags[group.key])}
                                    onChange={(e) =>
                                      setSaveRuleFlags((prev) => ({
                                        ...prev,
                                        [group.key]: e.target.checked,
                                      }))
                                    }
                                  />
                                  {uiText("Remember as rule")}
                                </label>
                              )}
                          </div>

                          <div style={{ display: "flex", gap: "8px" }}>
                            <button
                              type="button"
                              className="secondary compact-btn"
                              disabled={isBusy}
                              onClick={() => void handleDismissGroup(group)}
                            >
                              <Trash2 size={14} /> {uiText("Dismiss")}
                            </button>
                            <button
                              type="button"
                              className="primary compact-btn"
                              disabled={isBusy || transferInvalid}
                              onClick={() => void handleApproveGroup(group)}
                            >
                              <Check size={15} />{" "}
                              {workingKey === group.key
                                ? uiText("Saving…")
                                : effectiveType === "transfer"
                                  ? `${uiText("Record transfer")} (${group.count})`
                                  : `${uiText("Approve")} (${group.count})`}
                            </button>
                          </div>
                        </div>

                        {/* Expandable individual rows */}
                        {isExpanded && (
                          <div
                            style={{
                              borderTop: "1px solid var(--border)",
                              paddingTop: "8px",
                              display: "grid",
                              gap: "6px",
                            }}
                          >
                            {group.alerts.map((a) => (
                              <div
                                key={a.id}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  gap: "8px",
                                  fontSize: "0.82rem",
                                  padding: "4px 6px",
                                  borderRadius: "6px",
                                  background: "var(--bg)",
                                }}
                              >
                                <span className="muted">{a.parsed_date}</span>
                                <span style={{ flex: 1 }}>
                                  {a.parsed_payee || a.subject}
                                  {a.card_last4 ? ` · *${a.card_last4}` : ""}
                                </span>
                                <span
                                  style={{
                                    fontFamily:
                                      "var(--font-mono, ui-monospace, monospace)",
                                  }}
                                >
                                  {money(
                                    a.parsed_amount ||
                                      a.parsed_original_amount ||
                                      0,
                                    a.parsed_currency || group.primaryCurrency,
                                  )}
                                </span>
                                <button
                                  type="button"
                                  className="icon-button"
                                  aria-label={uiText("Dismiss single alert")}
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onDismissStagedAlerts([a.id])
                                  }
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {filteredStagedGroups
                    .flatMap((g) => g.alerts)
                    .map((alert) => {
                      const acc = alert.account_id
                        ? accountById.get(alert.account_id)
                        : undefined;
                      const cur =
                        alert.parsed_currency ||
                        (acc ? accountCurrency(acc) : "AED");
                      return (
                        <div
                          key={alert.id}
                          style={{
                            border: "1px solid var(--border)",
                            borderRadius: "10px",
                            padding: "10px 14px",
                            background: "var(--surface)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "10px",
                            flexWrap: "wrap",
                          }}
                        >
                          <div style={{ display: "grid", gap: "2px" }}>
                            <strong>{alert.parsed_payee || alert.subject}</strong>
                            <span className="muted" style={{ fontSize: "0.78rem" }}>
                              {alert.parsed_date}
                              {acc ? ` · ${acc.name}` : ""}
                              {alert.card_last4 ? ` · *${alert.card_last4}` : ""}
                            </span>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                            }}
                          >
                            <strong
                              style={{
                                fontFamily:
                                  "var(--font-mono, ui-monospace, monospace)",
                              }}
                            >
                              {concealed(
                                alert.parsed_amount ||
                                  alert.parsed_original_amount ||
                                  0,
                                cur,
                              )}
                            </strong>
                            <button
                              type="button"
                              className="secondary compact-btn"
                              disabled={isBusy}
                              onClick={() =>
                                void onDismissStagedAlerts([alert.id])
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: UNCATEGORISED IN LEDGER */}
      {tab === "uncategorised" && (
        <div style={{ display: "grid", gap: "12px" }}>
          {totalUncatCount === 0 ? (
            <div
              className="empty"
              style={{
                padding: "36px 20px",
                border: "1px dashed var(--border)",
                borderRadius: "14px",
              }}
            >
              <CheckCheck size={28} />
              <h3>{uiText("Every transaction is categorised")}</h3>
              <p className="muted">
                {uiText(
                  "Transactions imported with “Import all as Uncategorised” appear here grouped by merchant for quick cleanup.",
                )}
              </p>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={uiText("Filter uncategorised merchants…")}
                  style={{ minWidth: "220px" }}
                />
                <select
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  aria-label={uiText("Filter by account")}
                  style={{ width: "auto", minWidth: "150px" }}
                >
                  <option value="">{uiText("All accounts")}</option>
                  {ledger.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "grid", gap: "10px" }}>
                {filteredUncatGroups.map((group) => {
                  const uKey = `uncat:${group.key}`;
                  const effectiveType = effectiveUncatType(group);
                  const isTransferMode =
                    effectiveType === "transfer" &&
                    Boolean(onConvertLedgerGroupToTransfer) &&
                    ledger.accounts.length >= 2;
                  const chosenCat =
                    categoryOverrides[uKey] ?? group.suggestedCategoryId ?? "";
                  const transferPair = isTransferMode
                    ? resolvedTransferAccountsForUncat(group)
                    : null;
                  const transferInvalid =
                    isTransferMode &&
                    (!transferPair?.fromAccountId ||
                      !transferPair?.toAccountId ||
                      transferPair.fromAccountId === transferPair.toAccountId);
                  return (
                    <div
                      key={group.key}
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: "12px",
                        padding: "14px 16px",
                        background: "var(--surface)",
                        display: "grid",
                        gap: "10px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "10px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <strong>{group.label}</strong>
                          <span
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: "var(--bg)",
                              border: "1px solid var(--border)",
                            }}
                          >
                            {group.count}{" "}
                            {group.count === 1 ? uiText("txn") : uiText("txns")}
                          </span>
                          {group.likelyTransfer && (
                            <span
                              style={{
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                padding: "2px 8px",
                                borderRadius: "999px",
                                background: "rgba(37, 99, 235, 0.12)",
                                color: "#1d4ed8",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              <ArrowLeftRight size={11} />
                              {uiText("Card payment / transfer")}
                            </span>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                          <span className="muted" style={{ fontSize: "0.78rem" }}>
                            {group.oldestDate === group.newestDate
                              ? group.newestDate
                              : `${group.oldestDate} → ${group.newestDate}`}
                          </span>
                          <strong
                            style={{
                              fontFamily: "var(--font-mono, ui-monospace, monospace)",
                            }}
                          >
                            {concealed(group.totalMinor, group.primaryCurrency)}
                          </strong>
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "10px",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                          {onConvertLedgerGroupToTransfer &&
                            ledger.accounts.length >= 2 && (
                              <select
                                value={isTransferMode ? "transfer" : "category"}
                                disabled={isBusy}
                                aria-label={`${uiText("Action for")} ${group.label}`}
                                onChange={(e) =>
                                  setTypeOverrides((prev) => ({
                                    ...prev,
                                    [uKey]:
                                      e.target.value === "transfer"
                                        ? "transfer"
                                        : group.type === "income"
                                          ? "income"
                                          : "expense",
                                  }))
                                }
                                style={{ width: "auto", minWidth: "124px" }}
                              >
                                <option value="category">
                                  {uiText("Categorise")}
                                </option>
                                <option value="transfer">
                                  {uiText("Transfer")}
                                </option>
                              </select>
                            )}

                          {isTransferMode && transferPair ? (
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                flexWrap: "wrap",
                              }}
                            >
                              <select
                                value={transferPair.fromAccountId}
                                disabled={isBusy}
                                aria-label={`${uiText("From account for")} ${group.label}`}
                                onChange={(e) =>
                                  setTransferOverrides((prev) => ({
                                    ...prev,
                                    [uKey]: {
                                      ...prev[uKey],
                                      fromAccountId: e.target.value,
                                    },
                                  }))
                                }
                                style={{ width: "auto", minWidth: "150px" }}
                              >
                                {ledger.accounts.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {uiText("From:")} {a.name}
                                  </option>
                                ))}
                              </select>
                              <span className="muted" style={{ fontWeight: 700 }}>
                                →
                              </span>
                              <select
                                value={transferPair.toAccountId}
                                disabled={isBusy}
                                aria-label={`${uiText("To account for")} ${group.label}`}
                                onChange={(e) =>
                                  setTransferOverrides((prev) => ({
                                    ...prev,
                                    [uKey]: {
                                      ...prev[uKey],
                                      toAccountId: e.target.value,
                                    },
                                  }))
                                }
                                style={{ width: "auto", minWidth: "150px" }}
                              >
                                {ledger.accounts.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {uiText("To:")} {a.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <>
                              <select
                                value={chosenCat}
                                disabled={isBusy}
                                onChange={(e) =>
                                  setCategoryOverrides((prev) => ({
                                    ...prev,
                                    [uKey]: e.target.value,
                                  }))
                                }
                                style={{ width: "auto", minWidth: "200px" }}
                              >
                                <option value="">{uiText("Choose category…")}</option>
                                {ledger.categories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.emoji ? `${c.emoji} ` : ""}
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              {chosenCat && onSaveRule && (
                                <label
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "6px",
                                    fontSize: "0.82rem",
                                    cursor: "pointer",
                                    whiteSpace: "nowrap",
                                    width: "auto",
                                    margin: 0,
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    style={{ width: "auto", margin: 0 }}
                                    checked={Boolean(saveRuleFlags[uKey])}
                                    onChange={(e) =>
                                      setSaveRuleFlags((prev) => ({
                                        ...prev,
                                        [uKey]: e.target.checked,
                                      }))
                                    }
                                  />
                                  {uiText("Remember as rule")}
                                </label>
                              )}
                            </>
                          )}
                        </div>

                        <button
                          type="button"
                          className="primary compact-btn"
                          disabled={
                            isBusy ||
                            (isTransferMode ? transferInvalid : !chosenCat)
                          }
                          onClick={() => void handleCategoriseUncatGroup(group)}
                        >
                          <Check size={15} />{" "}
                          {workingKey === uKey
                            ? uiText("Applying…")
                            : isTransferMode
                              ? `${uiText("Convert to transfer")} (${group.count})`
                              : `${uiText("Apply to all")} (${group.count})`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: UNPARSED FORMATS (LOCAL CLUSTERS + OPT-IN E2E ENCRYPTED DESKTOP SYNC) */}
      {tab === "unparsed" && (
        <div style={{ display: "grid", gap: "14px" }}>
          <div
            className="notice"
            style={{
              margin: 0,
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "0.86rem",
            }}
          >
            <ShieldCheck size={16} style={{ flexShrink: 0 }} />
            <span>
              {uiText(
                "Unparsed alerts are grouped by sentence shape so you only teach each bank format once. Remote desktop sync is opt-in and end-to-end encrypted (AES-256-GCM) — Supabase never sees plaintext SMS text.",
              )}
            </span>
          </div>

          {/* Remote E2E-encrypted clusters synced from phone */}
          {encryptedClusters.length > 0 && (
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "12px",
                padding: "14px 16px",
                background: "var(--surface)",
                display: "grid",
                gap: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <Lock size={16} />
                  <strong>
                    {uiText("Encrypted formats from your phone")} (
                    {encryptedClusters.length})
                  </strong>
                </div>
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  {uiText("AES-256-GCM · Passphrase stays in memory only")}
                </span>
              </div>

              {encryptedClusters.some((c) => !decryptedById[c.id]) && (
                <div
                  style={{
                    display: "flex",
                    gap: "8px",
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      display: "inline-flex",
                      alignItems: "center",
                      flex: "1 1 240px",
                    }}
                  >
                    <KeyRound
                      size={14}
                      style={{
                        position: "absolute",
                        left: "10px",
                        opacity: 0.65,
                        pointerEvents: "none",
                      }}
                    />
                    <input
                      type="password"
                      value={unlockPassphrase}
                      onChange={(e) => setUnlockPassphrase(e.target.value)}
                      placeholder={uiText(
                        "Enter 4-word pairing passphrase (e.g. amber-cedar-falcon-harbor)",
                      )}
                      style={{ paddingLeft: "30px", width: "100%" }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleUnlockEncryptedClusters();
                        }
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="primary compact-btn"
                    onClick={() => void handleUnlockEncryptedClusters()}
                  >
                    <Unlock size={14} /> {uiText("Unlock locally")}
                  </button>
                </div>
              )}

              {decryptError && (
                <p role="alert" style={{ margin: 0, fontSize: "0.84rem", color: "#b91c1c" }}>
                  {decryptError}
                </p>
              )}

              <div style={{ display: "grid", gap: "10px" }}>
                {encryptedClusters.map((rec) => {
                  const dec = decryptedById[rec.id];
                  return (
                    <div
                      key={rec.id}
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: "10px",
                        padding: "12px 14px",
                        background: "var(--bg)",
                        display: "grid",
                        gap: "8px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <strong>{dec?.sender || rec.sender_norm}</strong>
                          <span
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: 600,
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: "var(--surface)",
                              border: "1px solid var(--border)",
                            }}
                          >
                            {rec.message_count}{" "}
                            {rec.message_count === 1
                              ? uiText("message")
                              : uiText("messages")}
                          </span>
                        </div>
                        <span className="muted" style={{ fontSize: "0.76rem" }}>
                          {dec ? uiText("Decrypted locally") : uiText("Locked ciphertext")}
                        </span>
                      </div>

                      {dec ? (
                        <>
                          {dec.sample_bodies.map((sample, idx) => (
                            <p
                              key={idx}
                              style={{
                                margin: 0,
                                fontSize: "0.84rem",
                                padding: "8px 10px",
                                borderRadius: "8px",
                                background: "var(--surface)",
                                fontFamily: "var(--font-mono, ui-monospace, monospace)",
                                wordBreak: "break-word",
                              }}
                            >
                              {sample}
                            </p>
                          ))}
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "flex-end",
                              gap: "8px",
                            }}
                          >
                            {onDeleteEncryptedCluster && (
                              <button
                                type="button"
                                className="secondary compact-btn"
                                disabled={isBusy}
                                onClick={() => void onDeleteEncryptedCluster(rec.id)}
                              >
                                <Trash2 size={14} /> {uiText("Delete")}
                              </button>
                            )}
                            {onTeachSms && dec.sample_bodies[0] && (
                              <button
                                type="button"
                                className="primary compact-btn"
                                disabled={isBusy}
                                onClick={() =>
                                  onTeachSms(
                                    {
                                      sender: dec.sender,
                                      body: dec.sample_bodies[0],
                                      received_at: dec.newest_received_at,
                                    },
                                    { encryptedClusterId: rec.id },
                                  )
                                }
                              >
                                <GraduationCap size={15} />{" "}
                                {uiText("Teach Fuloos")}
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "8px",
                          }}
                        >
                          <span className="muted" style={{ fontSize: "0.8rem" }}>
                            {uiText(
                              "Enter your pairing passphrase above to read and teach this bank format.",
                            )}
                          </span>
                          {onDeleteEncryptedCluster && (
                            <button
                              type="button"
                              className="secondary compact-btn"
                              disabled={isBusy}
                              onClick={() => void onDeleteEncryptedCluster(rec.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Local clustered unparsed SMSes */}
          {localClusters.length > 0 && (
            <div style={{ display: "grid", gap: "10px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <strong>
                  {uiText("Unparsed formats on this device")} ({localClusters.length}{" "}
                  {localClusters.length === 1 ? uiText("format") : uiText("formats")}{" "}
                  · {unparsedItems.length}{" "}
                  {unparsedItems.length === 1 ? uiText("message") : uiText("messages")})
                </strong>
                {onUploadEncryptedClusters && (
                  <button
                    type="button"
                    className="secondary compact-btn"
                    onClick={() => setEncryptPanelOpen((v) => !v)}
                  >
                    <Lock size={14} /> {uiText("Encrypt & send to desktop")}
                  </button>
                )}
              </div>

              {encryptPanelOpen && onUploadEncryptedClusters && (
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "12px",
                    padding: "12px 14px",
                    background: "var(--surface)",
                    display: "grid",
                    gap: "10px",
                  }}
                >
                  <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                    {uiText(
                      "Encrypts up to 2 sample messages per format with AES-256-GCM before uploading. Copy this pairing passphrase to unlock them on desktop:",
                    )}
                  </p>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      value={uploadPassphrase}
                      onChange={(e) => setUploadPassphrase(e.target.value)}
                      style={{
                        flex: "1 1 220px",
                        fontFamily: "var(--font-mono, ui-monospace, monospace)",
                      }}
                    />
                    <button
                      type="button"
                      className="secondary compact-btn"
                      onClick={() => {
                        void navigator.clipboard?.writeText(uploadPassphrase);
                        setCopiedPass(true);
                        setTimeout(() => setCopiedPass(false), 1800);
                      }}
                    >
                      <Copy size={14} />{" "}
                      {copiedPass ? uiText("Copied") : uiText("Copy")}
                    </button>
                    <button
                      type="button"
                      className="primary compact-btn"
                      disabled={isBusy || uploadPassphrase.trim().length < 6}
                      onClick={() => void handleEncryptAndUploadLocalClusters()}
                    >
                      <Upload size={14} />{" "}
                      {workingKey === "__e2e_upload__"
                        ? uiText("Encrypting…")
                        : uiText("Encrypt & sync")}
                    </button>
                  </div>
                </div>
              )}

              {localClusters.map((cluster, idx) =>
                renderClusterCard(cluster, idx),
              )}
            </div>
          )}

          {localClusters.length === 0 && encryptedClusters.length === 0 && (
            <div
              className="empty"
              style={{
                padding: "36px 20px",
                border: "1px dashed var(--border)",
                borderRadius: "14px",
              }}
            >
              <CheckCheck size={28} />
              <h3>{uiText("No unparsed SMS formats waiting")}</h3>
              <p className="muted">
                {uiText(
                  "All recognised bank alerts are parsed automatically. Any unfamiliar bank formats will cluster here.",
                )}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
