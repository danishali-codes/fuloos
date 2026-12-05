import type { TeachSmsTarget } from "./TeachSmsModal";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BatteryCharging,
  Bell,
  Check,
  CreditCard,
  History,
  Inbox,
  Link2,
  MessageSquareText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ImportTransaction } from "./csv";
import {
  errorMessage,
  money,
  type CapturedAlert,
  type Ledger,
} from "./domain";
import { translateText as uiText } from "./i18n";
import { loadLedgerModel, type ModelState } from "./ledger/loader";
import { loadMap } from "./ledger/mapping";
import {
  makeExample,
  type LearningExample,
  type LearningSettings,
} from "./ledger/learning";
import type { LearningStore } from "./ledger/learningStore";
import { ALL_SMS_BANKS } from "./sms/bankTemplates";
import { smsRecordId } from "./sms/hash";
import { clusterUnparsedSms } from "./sms/cluster";
import { maskForDisplay, stripBalanceAndLimitClauses } from "./ledger/sms";
import type { LearnedTemplate } from "./sms/types";
import { hasMoneyAndTransactionVerb } from "./sms/parse";
import { buildAlertDraftsFromDecisions } from "./triageInbox";
import {
  platformBridge,
  type SmsPermissionStatus,
  type UnparsedSmsItem,
} from "./mobile/platformBridge";
import {
  createDefaultSmsLink,
  normalizeCardLast4,
  normalizeSender,
  validateSmsLink,
  type DiscoveredSmsSender,
  type SmsAccountLink,
  type SmsLinkAction,
  type SmsAutoAddMode,
} from "./mobile/smsLinks";
import {
  collectExistingDedupeKeys,
  groupBackfillForReview,
  prepareEngineState,
  processSingleSms,
  rescueSkippedSms,
  type BackfillSummary,
  type RawNativeSms,
  type SmsDecision,
  type SmsSkipCategory,
  type SmsEngineContext,
  canImportSms,
  backfillReviewBody,
  computeSmsHash,
} from "./mobile/smsPipeline";

type ModalView = "overview" | "link_form" | "backfill";

const SUPPORTED_BANKS = [...ALL_SMS_BANKS];

function skipReviewKey(decision: SmsDecision): string {
  // An exact copy shares its identity hash with the recovered original, but
  // its review checkbox must not alter or claim the original's selection.
  return decision.duplicate ? `duplicate:${decision.androidSmsId ?? ""}:${decision.smsHash}` : decision.smsHash;
}

function makeLinkId(): string {
  return `smslink_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function SmsAutoCaptureModal({
  demo,
  ledger,
  owner,
  learning,
  links,
  learnedTemplates = [],
  initialAccountId,
  entryAction,
  savedGroup,
  backendKind,
  onLinksChange,
  onImportTransactions,
  onStageToInbox,
  onOpenTriageInbox,
  smsOwnerKey,
  onTeach,
  onUnparsedAdded,
  onOpenCaptureAlerts,
  onClose,
}: {
  demo: boolean;
  ledger: Ledger;
  owner: string;
  learning: LearningStore;
  links: SmsAccountLink[];
  learnedTemplates?: LearnedTemplate[];
  initialAccountId?: string;
  entryAction?: SmsLinkAction;
  backendKind: "supabase" | "pocketbase";
  savedGroup?: { items: UnparsedSmsItem[]; link: SmsAccountLink } | null;
  onLinksChange: (next: SmsAccountLink[]) => Promise<void>;
  onImportTransactions: (
    rows: ImportTransaction[],
    progress: (n: number) => void,
    source?: string,
    onSaved?: (n: number) => void,
  ) => Promise<void>;
  onStageToInbox?: (
    drafts: Omit<CapturedAlert, "id">[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<number>;
  onOpenTriageInbox?: () => void;
  smsOwnerKey: string;
  onTeach?: (target: TeachSmsTarget) => void;
  onUnparsedAdded?: () => void;
  onOpenCaptureAlerts: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const linksRef = useRef(links);
  linksRef.current = links;
  const [view, setView] = useState<ModalView>(
    entryAction?.kind === "backfill" ? "backfill" : entryAction || initialAccountId ? "link_form" : "overview",
  );
  const [perms, setPerms] = useState<SmsPermissionStatus | null>(null);
  const [senders, setSenders] = useState<DiscoveredSmsSender[]>([]);
  const [loadingSenders, setLoadingSenders] = useState(false);
  const [modelState, setModelState] = useState<ModelState>({ status: "loading" });
  const [learningSettings, setLearningSettings] =
    useState<LearningSettings | null>(null);
  const [learningExamples, setLearningExamples] = useState<LearningExample[]>([]);
  const [categoryMap, setCategoryMap] = useState(
    () => loadMap(owner, ledger.categories).map,
  );
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);

  // Link form state
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(
    initialAccountId || ledger.accounts[0]?.id || "",
  );
  const [selectedSenders, setSelectedSenders] = useState<string[]>([]);
  const [customSender, setCustomSender] = useState("");
  const [bankTemplate, setBankTemplate] = useState<string>("");
  const [cardLast4, setCardLast4] = useState<string>("");
  const [autoAddMode, setAutoAddMode] = useState<SmsAutoAddMode>(
    "auto_high_confidence",
  );
  const [confidencePct, setConfidencePct] = useState(60);

  // Backfill state
  const [backfillLink, setBackfillLink] = useState<SmsAccountLink | null>(null);
  const [backfillScanning, setBackfillScanning] = useState(false);
  const [backfillScannedCount, setBackfillScannedCount] = useState(0);
  const [backfillUnparsedSummary, setBackfillUnparsedSummary] = useState<{
    messages: number;
    clusters: number;
  } | null>(null);
  const [backfillSummary, setBackfillSummary] =
    useState<BackfillSummary | null>(null);
  const [backfillAllDecisions, setBackfillAllDecisions] = useState<
    SmsDecision[]
  >([]);
  // Strictly in-memory local SMS bodies for the skip-inspection accordion (never uploaded).
  const [backfillRawByHash, setBackfillRawByHash] = useState<
    Record<string, RawNativeSms>
  >({});
  const [backfillEngineCtx, setBackfillEngineCtx] =
    useState<SmsEngineContext | null>(null);
  const [requestedReview, setRequestedReview] = useState<Set<string>>(() => new Set());
  const [openSkipBuckets, setOpenSkipBuckets] = useState<Set<SmsSkipCategory>>(() => new Set());
  const [skipLimits, setSkipLimits] = useState<Partial<Record<SmsSkipCategory, number>>>({});
  const [rescuedByHash, setRescuedByHash] = useState<
    Record<string, SmsDecision>
  >({});
  const [groupCategories, setGroupCategories] = useState<
    Record<string, string>
  >({});
  const [onlySinceOpeningDate, setOnlySinceOpeningDate] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const isAndroid = platformBridge.getPlatform() === "android";
  const canReadNativeSms =
    isAndroid && Boolean(perms?.supportsDirectSms && perms?.readSms);

  const categoryIds = useMemo(
    () => new Set(ledger.categories.map((c) => c.id)),
    [ledger.categories],
  );
  const accountById = useMemo(
    () => new Map(ledger.accounts.map((a) => [a.id, a])),
    [ledger.accounts],
  );

  useEffect(() => {
    dialog.current?.showModal();
    let live = true;
    void platformBridge.getPermissionStatus().then((p) => {
      if (live) setPerms(p);
    });
    void loadLedgerModel().then((m) => live && setModelState(m));
    void learning
      .load(categoryIds)
      .then((data) => {
        if (!live) return;
        setLearningSettings(data.settings);
        setLearningExamples(data.examples);
        if (data.storedMap) {
          setCategoryMap((prev) => ({ ...prev, ...data.storedMap }));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (view !== "link_form") return;
    if (canReadNativeSms || demo) {
      void refreshSenders();
    }
  }, [view, canReadNativeSms, demo]);

  useEffect(() => {
    if (entryAction?.kind === "edit") startEditLink(entryAction.link);
    if (entryAction?.kind === "add") startNewLink();
    if (entryAction?.kind === "backfill") void runHistoricalScan(entryAction.link);
  }, []);

  async function refreshSenders() {
    setLoadingSenders(true);
    setError("");
    try {
      const list = await platformBridge.listSmsSenders(demo);
      setSenders(list);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingSenders(false);
    }
  }

  async function handleRequestPermissions() {
    setBusy(true);
    setError("");
    try {
      const next = await platformBridge.requestSmsPermissions();
      setPerms(next);
      if (next.readSms) {
        setStatusMsg("SMS permissions granted. You can now link bank senders.");
        await refreshSenders();
      } else {
        setError(
          "SMS permission was not granted. On Android 13+, sideloaded APKs require enabling 'Allow restricted settings' in App Info first.",
        );
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function startNewLink(preselectedAccountId?: string) {
    setEditingLinkId(null);
    setAccountId(preselectedAccountId || ledger.accounts[0]?.id || "");
    setSelectedSenders([]);
    setCustomSender("");
    setBankTemplate("");
    setCardLast4("");
    setAutoAddMode("auto_high_confidence");
    setConfidencePct(60);
    setError("");
    setStatusMsg("");
    setView("link_form");
  }

  function startEditLink(link: SmsAccountLink) {
    setEditingLinkId(link.id);
    setAccountId(link.account_id);
    setSelectedSenders(link.senders);
    setCustomSender("");
    setBankTemplate(link.bank_template || "");
    setCardLast4(link.card_last4 || "");
    setAutoAddMode(link.auto_add_mode);
    setConfidencePct(Math.round((link.confidence_threshold ?? 0.6) * 100));
    setError("");
    setStatusMsg("");
    setView("link_form");
  }

  function toggleSender(senderObj: DiscoveredSmsSender) {
    const norm = senderObj.normalized;
    setSelectedSenders((prev) => {
      const exists = prev.includes(norm);
      const next = exists ? prev.filter((s) => s !== norm) : [...prev, norm];
      if (!exists && !bankTemplate && senderObj.detectedBank) {
        setBankTemplate(senderObj.detectedBank);
      }
      return next;
    });
  }

  function addCustomSender() {
    const norm = normalizeSender(customSender);
    if (!norm) return;
    if (!selectedSenders.includes(norm)) {
      setSelectedSenders((prev) => [...prev, norm]);
    }
    setCustomSender("");
  }

  const availableCardsForSelectedSenders = useMemo(() => {
    const set = new Set<string>();
    for (const s of senders) {
      if (selectedSenders.includes(s.normalized)) {
        for (const c of s.detectedCardLast4s) set.add(c);
      }
    }
    return [...set].sort();
  }, [senders, selectedSenders]);

  async function handleSaveLink(runBackfillAfter: boolean) {
    setError("");
    setStatusMsg("");
    try {
      const allSenders = [
        ...selectedSenders,
        ...(customSender.trim() ? [normalizeSender(customSender)] : []),
      ].filter(Boolean);
      const uniqueSenders = [...new Set(allSenders)];
      const existing = editingLinkId
        ? links.find((l) => l.id === editingLinkId)
        : undefined;
      const base = createDefaultSmsLink(
        accountId,
        uniqueSenders,
        bankTemplate || null,
        cardLast4 || null,
      );
      const draft: SmsAccountLink = {
        ...base,
        id: existing?.id ?? makeLinkId(),
        auto_add_mode: autoAddMode,
        confidence_threshold: Math.max(0.3, Math.min(0.99, confidencePct / 100)),
        enabled: existing?.enabled ?? true,
        last_synced_at: existing?.last_synced_at ?? 0,
        created_at: existing?.created_at ?? new Date().toISOString(),
      };
      validateSmsLink(draft, ledger.accounts, links);

      setBusy(true);
      const nextLinks = existing
        ? links.map((l) => (l.id === existing.id ? draft : l))
        : [...links, draft];
      await onLinksChange(nextLinks);

      if (runBackfillAfter && (canReadNativeSms || demo)) {
        await runHistoricalScan(draft, nextLinks);
      } else {
        setStatusMsg("SMS account link saved.");
        if (entryAction) onClose();
        else setView("overview");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (savedGroup) void runHistoricalScan(savedGroup.link, links, savedGroup.items);
  }, [savedGroup]);

  async function runHistoricalScan(
    targetLink: SmsAccountLink,
    activeLinks: SmsAccountLink[] = links,
    savedItems?: UnparsedSmsItem[],
  ) {
    setBackfillLink(targetLink);
    setView("backfill");
    setBackfillScanning(true);
    setBackfillScannedCount(0);
    setBackfillUnparsedSummary(null);
    setBackfillSummary(null);
    setBackfillRawByHash({});
    setBackfillEngineCtx(null);
    setRescuedByHash({});
    setRequestedReview(new Set());
    setOpenSkipBuckets(new Set());
    setSkipLimits({});
    setGroupCategories({});
    setError("");
    setStatusMsg("");

    try {
      const allMessages: RawNativeSms[] = (savedItems ?? []).map(item => ({
        sender: item.sender, body: item.body, timestampMs: Date.parse(item.received_at),
      }));
      let offset = 0;
      const pageSize = 500;
      while (!savedItems) {
        const page = await platformBridge.readHistoricalSms(targetLink.senders, {
          sinceTimestampMs: 0,
          limit: pageSize,
          offset,
          demoFallback: demo,
        });
        allMessages.push(...page.messages);
        setBackfillScannedCount(allMessages.length);
        if (!page.hasMore || page.messages.length === 0) break;
        offset += page.messages.length;
        if (offset >= 25000) break;
      }

      // Sort oldest -> newest for consistent duplicate checks & balance ordering.
      allMessages.sort((a, b) => a.timestampMs - b.timestampMs);

      const transactionIds = new Set(ledger.transactions.map(t => t.id));
      const processedSmsHashes = [
        ...await platformBridge.getHandledSmsHashes(owner),
        ...(ledger.captured_alerts ?? []).flatMap(a => a.sms_hash ? [a.sms_hash] : []),
      ];
      for (const raw of allMessages) {
        const hash = computeSmsHash(raw);
        if (transactionIds.has(smsRecordId(targetLink.account_id, hash, backendKind))) processedSmsHashes.push(hash);
      }
      const ctx: SmsEngineContext = {
        links: [{ ...targetLink, enabled: true }, ...activeLinks.filter((l) => l.id !== targetLink.id)],
        accounts: ledger.accounts.map((a) => ({
          id: a.id,
          name: a.name,
          type: a.type,
          opening_date: a.opening_date,
          currency: a.currency,
        })),
        categories: ledger.categories.map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color,
          emoji: c.emoji,
        })),
        rules: ledger.rules ?? [],
        learningSettings,
        learningExamples,
        categoryMap,
        baseModel: modelState.status === "ready" ? modelState.model : null,
        existingKeys: collectExistingDedupeKeys(
          ledger.transactions,
          ledger.captured_alerts ?? [],
          targetLink.account_id,
        ),
        learnedTemplates,
        processedSmsHashes,
      };

      const prepared = prepareEngineState(ctx);
      const rawByHash: Record<string, RawNativeSms> = {};
      const bodyByHash = new Map<string, string>();
      const decisions = allMessages.map((m) => {
        const parsed = processSingleSms(m, ctx, prepared);
        // Money-looking messages without a validated amount go to the local
        // format editor, not the merchant categorizer or a zero-value draft.
        const d: SmsDecision = parsed.parsedV1?.kind === "unknown" && parsed.warnings?.includes("low_confidence_parse")
          ? { ...parsed, action: "unparsed", skipCategory: "unparsed", transaction: undefined }
          : parsed;
        // Keep OTP bodies out of component state, including duplicate/other-card messages.
        const reviewBody = backfillReviewBody(m.body);
        if (d.smsHash && reviewBody) {
          rawByHash[d.smsHash] = m;
        }
        // Messages routed to a different card link on the same bank sender are shown
        // transparently in the skip breakdown ("Other card on same sender") instead of
        // disappearing silently.
        if (d.linkId && d.linkId !== targetLink.id) {
          const otherAcc = accountById.get(d.accountId ?? "");
          return {
            ...d,
            action: "skip" as const,
            skipCategory: "other_card" as const,
            skipReason: otherAcc
              ? `Matched another linked account (${otherAcc.name}${d.cardLast4 ? ` · ••${d.cardLast4}` : ""}).`
              : `Matched another card linked to this sender${d.cardLast4 ? ` (••${d.cardLast4})` : ""}.`,
            duplicate: false,
            transaction: undefined,
          };
        }
        if (
          d.action === "unparsed" &&
          d.skipCategory !== "balance_notice" &&
          d.smsHash &&
          reviewBody
        ) {
          bodyByHash.set(d.smsHash, reviewBody);
        }
        if (savedItems && d.transaction && !d.duplicate) {
          return { ...d, action: "unparsed" as const, skipCategory: "unparsed" as const };
        }
        return d;
      });

      // Persist unparsed messages locally (never uploaded in plaintext) and cluster them
      const unparsedPayload = decisions
        .filter(
          (d) =>
            d.action === "unparsed" &&
            d.skipCategory !== "balance_notice" &&
            bodyByHash.has(d.smsHash),
        )
        .map((d) => ({
          sender: d.sender,
          received_at: new Date(d.timestampMs || Date.now()).toISOString(),
          sms_hash: d.smsHash,
          body: bodyByHash.get(d.smsHash) || "",
        }));
      if (!savedItems && unparsedPayload.length > 0) {
        const clustered = clusterUnparsedSms(unparsedPayload);
        setBackfillUnparsedSummary({
          messages: unparsedPayload.length,
          clusters: clustered.length,
        });
        await platformBridge.insertUnparsedSmsBatch(unparsedPayload, smsOwnerKey);
        onUnparsedAdded?.();
      }

      const summary = groupBackfillForReview(decisions);
      const defaults: Record<string, string> = {};
      for (const g of summary.merchantGroups) {
        if (g.suggestedCategoryId) defaults[g.key] = g.suggestedCategoryId;
      }

      setBackfillAllDecisions(decisions);
      setBackfillRawByHash(rawByHash);
      setBackfillEngineCtx(ctx);
      setBackfillSummary(summary);
      setGroupCategories(defaults);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBackfillScanning(false);
    }
  }

  const reviewGroups = useMemo(() => {
    if (!backfillSummary || !backfillLink || !backfillEngineCtx) return [];
    const prepared = prepareEngineState(backfillEngineCtx);
    const rows = backfillSummary.skippedBuckets.flatMap(bucket => bucket.decisions.flatMap(original => {
      const raw = backfillRawByHash[original.smsHash];
      const body = raw ? backfillReviewBody(raw.body) : "";
      if (!raw || !body || original.duplicate || ["other_card", "unlinked_sender"].includes(bucket.category)) return [];
      if (bucket.category !== "unparsed" && !requestedReview.has(skipReviewKey(original))) return [];
      const d = rescueSkippedSms(raw, backfillLink, backfillEngineCtx, prepared);
      const noticeText = stripBalanceAndLimitClauses(body);
      // A notice may have a real movement plus a balance suffix: only expose
      // Teach if the non-balance part describes a specific money movement.
      const teachableNotice = bucket.category === "balance_notice" &&
        (hasMoneyAndTransactionVerb(noticeText) ||
          /\b(?:card|account)\s+movement\s*(?:of\s+)?(?:[A-Z]{3}\s*)?\d+(?:[.,]\d{1,3})\b/i.test(noticeText));
      const blocked = ["otp", "declined", "promo", "balance_notice"].includes(d.skipCategory ?? "") && !teachableNotice;
      const label = d.duplicate ? "Duplicate" : canImportSms(d) ? "Ready" :
        blocked ? "Non-transaction alert" : "Needs amount or format review";
      return [{ d, label, body, sender: d.sender,
        received_at: new Date(d.timestampMs).toISOString(), sms_hash: d.smsHash }];
    }));
    const actionable = rows.filter(row => row.label === "Ready" || row.label === "Needs amount or format review");
    return clusterUnparsedSms(actionable).sort((a, b) =>
      Number(b.items.some(row => row.label === "Ready" || row.d.warnings?.includes("ambiguous_dib_debit"))) -
      Number(a.items.some(row => row.label === "Ready" || row.d.warnings?.includes("ambiguous_dib_debit")))
      || b.count - a.count);

  }, [backfillSummary, backfillLink, backfillEngineCtx, backfillRawByHash, requestedReview]);

  function exclusionSummary(included: number) {
    const excluded = backfillAllDecisions.length - included;
    if (!excluded) return "";
    const counts = new Map<string, number>();
    for (const group of reviewGroups) {
      for (const { label } of group.items) {
        if (label !== "Ready") counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    if (backfillSummary?.duplicateCount) counts.set("Duplicate", backfillSummary.duplicateCount);
    const blocked = backfillSummary?.skippedCount ?? 0;
    const other = Math.max(0, blocked - reviewGroups.reduce((total, group) => total + group.count, 0));
    if (other) counts.set("Other excluded", other);
    const details = [...counts].map(([label, count]) => count + " " + label.toLowerCase());
    return ` ${excluded} messages excluded. ${details.join(" · ")}`;
  }

  function requestSkippedReview(decisions: SmsDecision[], review: boolean) {
    setRequestedReview(previous => {
      const next = new Set(previous);
      for (const decision of decisions) {
        if (review) next.add(skipReviewKey(decision));
        else next.delete(skipReviewKey(decision));
      }
      return next;
    });
    if (!review) selectRescues(decisions.filter(decision => !decision.duplicate), false);
  }

  function selectRescues(decisions: SmsDecision[], include: boolean) {
    setRescuedByHash(previous => {
      const next = { ...previous };
      for (const d of decisions) {
        if (include && canImportSms(d)) next[d.smsHash] = d;
        else delete next[d.smsHash];
      }
      return next;
    });
  }

  async function handleStageBackfillToInbox() {
    if (!backfillLink || !backfillSummary || !onStageToInbox) return;
    const account = accountById.get(backfillLink.account_id);
    const minDate = onlySinceOpeningDate ? account?.opening_date : undefined;

    const rescuedList = Object.values(rescuedByHash);
    const parsedDecisions = [
      ...backfillSummary.readyToImport,
      ...backfillSummary.lowConfidenceItems,
      ...rescuedList,
    ].filter((d) => {
      if (!canImportSms(d) || !d.transaction) return false;
      if (minDate && d.transaction.date < minDate) return false;
      return true;
    });

    if (!parsedDecisions.length) {
      setError("No new transactions to stage for the selected range.");
      return;
    }

    const batchId = `smsbatch_${Date.now().toString(36)}`;
    const drafts = buildAlertDraftsFromDecisions(parsedDecisions, batchId);

    setBusy(true);
    setError("");
    setImportProgress({ done: 0, total: drafts.length });
    try {
      const stagedCount = await onStageToInbox(drafts, (done, total) =>
        setImportProgress({ done, total }),
      );

      await platformBridge.markHashesProcessed(
        parsedDecisions.map((d) => ({
          smsHash: d.smsHash,
          androidSmsId: d.androidSmsId,
          accountId: backfillLink.account_id,
          status: "review",
        })),
        owner,
      );
      const stagedHashes = new Set(parsedDecisions.map((d) => d.smsHash));
      const nonStaged = backfillAllDecisions
        .filter(
          (d) => !d.duplicate && !stagedHashes.has(d.smsHash) && d.skipCategory !== "other_card" && d.action !== "unparsed" && !canImportSms(d),
        )
        .map((d) => ({
          smsHash: d.smsHash,
          androidSmsId: d.androidSmsId,
          accountId: backfillLink.account_id,
          status: d.action === "unparsed" ? "unparsed" : "skipped",
        }));
      if (!savedGroup && nonStaged.length) {
        await platformBridge.markHashesProcessed(nonStaged, owner);
      }

      const scannedNewestTs = backfillAllDecisions.reduce(
        (max, d) => Math.max(max, d.timestampMs || 0),
        0,
      );
      if (!savedGroup && !reviewGroups.some(group => group.items.some(item => !stagedHashes.has(item.sms_hash)))
        && scannedNewestTs > (backfillLink.last_synced_at || 0)) {
        const updatedLinks = linksRef.current.map((l) =>
          l.id === backfillLink.id
            ? {
                ...l,
                last_synced_at: Math.max(
                  l.last_synced_at || 0,
                  scannedNewestTs,
                ),
              }
            : l,
        );
        await onLinksChange(updatedLinks);
      }

      setStatusMsg(
        `Sent ${stagedCount} transactions to your Triage Inbox (no SMS text uploaded). ${exclusionSummary(stagedCount).trim()}`,
      );
      setImportProgress(null);
      if (!entryAction) setView("overview");
      else setBackfillSummary(null);
    } catch (e) {
      setError(errorMessage(e));
      setImportProgress(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleCommitBackfill(forceUncategorised = false) {
    if (!backfillLink || !backfillSummary) return;
    const account = accountById.get(backfillLink.account_id);
    const minDate = onlySinceOpeningDate ? account?.opening_date : undefined;

    const toImport: Array<{
      decision: SmsDecision;
      tx: ImportTransaction;
      learningExample?: LearningExample;
    }> = [];
    const backfillDecisionsSnapshot = backfillAllDecisions;
    const backfillLinkSnapshot = backfillLink;

    for (const d of backfillSummary.readyToImport) {
      if (!d.transaction || !canImportSms(d)) continue;
      if (minDate && d.transaction.date < minDate) continue;
      toImport.push({
        decision: d,
        tx: forceUncategorised
          ? { ...d.transaction, category_id: null }
          : d.transaction,
      });
    }

    for (const g of backfillSummary.merchantGroups) {
      const chosenCatId = forceUncategorised
        ? null
        : groupCategories[g.key] || null;
      for (const d of g.decisions) {
        if (!d.transaction || !canImportSms(d)) continue;
        if (minDate && d.transaction.date < minDate) continue;
        const tx: ImportTransaction = {
          ...d.transaction,
          category_id: d.transaction.type === "expense" ? chosenCatId : null,
        };
        let learningExample: LearningExample | undefined;
        if (
          learningSettings?.learn_consent &&
          tx.type === "expense" &&
          chosenCatId
        ) {
          const ex = makeExample({
            merchant: d.merchantClean ?? tx.payee,
            payee: tx.payee,
            amount: tx.amount,
            category_id: chosenCatId,
            suggested_category_id: g.suggestedCategoryId,
            source: "sms",
            model_version:
              modelState.status === "ready"
                ? modelState.model.meta.version
                : "rules",
          });
          if (ex) learningExample = ex;
        }
        toImport.push({ decision: d, tx, learningExample });
      }
    }

    for (const d of Object.values(rescuedByHash)) {
      if (!d.transaction || !canImportSms(d)) continue;
      if (minDate && d.transaction.date < minDate) continue;
      toImport.push({ decision: d, tx: forceUncategorised ? { ...d.transaction, category_id: null } : d.transaction });
    }

    const missingCount = backfillSummary.lowConfidenceItems.filter(d => !canImportSms(d)).length;
    const outcome = exclusionSummary(toImport.length) +
      (missingCount ? ` ${missingCount} parsed rows need amount review in Triage Inbox.` : "");
    if (!toImport.length) {
      setError("No valid new transactions to import." + outcome);
      return;
    }

    setBusy(true);
    setError("");
    setImportProgress({ done: 0, total: toImport.length });

    // Finalize hashes, learning rows, and catch-up watermark strictly as batches are
    // confirmed saved via onSaved so failed/cancelled imports never hide unsaved SMSes.
    let savedCount = 0;
    let finalized = false;
    let finalizeChain = Promise.resolve();
    const importedHashes = new Set(toImport.map((item) => item.decision.smsHash));
    const scannedNewestTs = backfillDecisionsSnapshot.reduce(
      (max, d) => Math.max(max, d.timestampMs || 0),
      0,
    );

    const onSaved = (n: number) => {
      const newlySaved = toImport.slice(savedCount, n);
      savedCount = Math.max(savedCount, n);
      if (!newlySaved.length) return;
      const isComplete = !finalized && savedCount >= toImport.length;
      if (isComplete) finalized = true;

      finalizeChain = finalizeChain
        .then(async () => {
          await platformBridge.markHashesProcessed(
            newlySaved.map(({ decision }) => ({
              smsHash: decision.smsHash,
              androidSmsId: decision.androidSmsId,
              accountId: backfillLinkSnapshot.account_id,
              status: "imported",
            })),
            owner,
          );

          const chunkExamples = newlySaved
            .map((item) => item.learningExample)
            .filter((ex): ex is LearningExample => Boolean(ex));
          if (chunkExamples.length) {
            await learning.addExamples(chunkExamples).catch(() => {});
          }

          if (isComplete) {
            const nonImportedEntries = backfillDecisionsSnapshot
              .filter(
                (d) =>
                  !d.duplicate && !importedHashes.has(d.smsHash) &&
                  d.skipCategory !== "other_card" && d.action !== "unparsed" && !canImportSms(d),
              )
              .map((d) => ({
                smsHash: d.smsHash,
                androidSmsId: d.androidSmsId,
                accountId: backfillLinkSnapshot.account_id,
                status: "skipped",
              }));
            if (!savedGroup && nonImportedEntries.length) {
              await platformBridge.markHashesProcessed(nonImportedEntries, owner);
            }

            if (!savedGroup && !reviewGroups.some(group => group.items.some(item => !importedHashes.has(item.sms_hash)))
              && scannedNewestTs > (backfillLinkSnapshot.last_synced_at || 0)) {
              const updatedLinks = linksRef.current.map((l) =>
                l.id === backfillLinkSnapshot.id
                  ? {
                      ...l,
                      last_synced_at: Math.max(
                        l.last_synced_at || 0,
                        scannedNewestTs,
                      ),
                    }
                  : l,
              );
              await onLinksChange(updatedLinks);
            }
          }
        })
        .catch(() => {
          // Non-fatal: saved transactions remain on the server; catch-up will reconcile metadata.
        });
    };

    try {
      await onImportTransactions(
        toImport.map(({ decision, tx }) => ({ ...tx, id: smsRecordId(tx.account_id, decision.smsHash, backendKind) })),
        (done) => setImportProgress({ done, total: toImport.length }),
        "SMS backfill:",
        onSaved,
      );
      await finalizeChain;

      setStatusMsg(
        demo
          ? `Imported ${toImport.length} transactions from ${backfillLinkSnapshot.senders.join(", ")}. Future SMS messages will now be captured automatically.` + outcome
          : `Queued ${toImport.length} transactions from ${backfillLinkSnapshot.senders.join(", ")} for import. Hashes and catch-up sync will finalize automatically as each batch saves.` + outcome,
      );
      setImportProgress(null);
      if (!entryAction) setView("overview");
      else setBackfillSummary(null);
    } catch (e) {
      setError(errorMessage(e));
      setImportProgress(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleLink(link: SmsAccountLink) {
    setBusy(true);
    try {
      await onLinksChange(
        links.map((l) =>
          l.id === link.id ? { ...l, enabled: !l.enabled } : l,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteLink(linkId: string) {
    setBusy(true);
    try {
      await onLinksChange(links.filter((l) => l.id !== linkId));
      setStatusMsg("SMS sender link removed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCatchUpNow() {
    setBusy(true);
    setError("");
    try {
      const enqueued = await platformBridge.triggerCatchUpSync();
      setStatusMsg(
        enqueued
          ? "Background SMS catch-up scan started."
          : "Background catch-up sync runs on the Android app.",
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const backfillAccount = backfillLink
    ? accountById.get(backfillLink.account_id)
    : null;

  return (
    <dialog
      ref={dialog}
      className="modal csv-modal sms-modal sms-auto-modal"
      aria-labelledby="sms-auto-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="modal-head">
        <div>
          <span className="eyebrow">{uiText("NATIVE SMS AUTOMATION")}</span>
          <h2 id="sms-auto-title">
            {view === "overview" && uiText("SMS Auto-Capture")}
            {view === "link_form" &&
              (editingLinkId
                ? uiText("Edit SMS Account Link")
                : uiText("Link Account to SMS Sender"))}
            {view === "backfill" && uiText("Scan Historical SMS")}
          </h2>
        </div>
        <button
          className="icon-button"
          disabled={busy}
          onClick={onClose}
          aria-label={uiText("Close SMS Auto-Capture")}
        >
          <X size={18} />
        </button>
      </div>

      <div className="csv-body">
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {statusMsg && (
          <p role="status" className="notice">
            {statusMsg}
          </p>
        )}

        {view === "overview" && (
          <>
            <div className="sms-privacy-banner">
              <ShieldCheck size={18} />
              <div>
                <strong>{uiText("On-device privacy first")}</strong>
                <p className="muted small">
                  {uiText(
                    "Raw bank SMS messages are parsed and categorized strictly on your phone. High-confidence transactions are added straight to your Qadr account; low-confidence items sync masked previews so you can confirm them on mobile or web.",
                  )}
                </p>
              </div>
            </div>

            {isAndroid && perms && !perms.supportsDirectSms && (
              <div className="sms-info-card">
                <Smartphone size={18} />
                <div>
                  <strong>{uiText("Play Store flavor installed")}</strong>
                  <p className="muted small">
                    {uiText(
                      "Direct SMS inbox access is available in the direct-install Android APK flavor. You can still review captured alerts and import SMS Backup XML files.",
                    )}
                  </p>
                </div>
              </div>
            )}

            {isAndroid && perms?.supportsDirectSms && !perms.readSms && (
              <div className="sms-permission-card">
                <div>
                  <strong>{uiText("Grant Android SMS & Notification Access")}</strong>
                  <p className="muted small">
                    {uiText(
                      "Allow Qadr to read bank senders for one-time historical import and listen for incoming alerts in the background.",
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void handleRequestPermissions()}
                >
                  {uiText("Enable SMS Access")}
                </button>
              </div>
            )}

            {!isAndroid && (
              <div className="sms-info-card">
                <Smartphone size={18} />
                <div>
                  <strong>
                    {demo
                      ? uiText("Interactive Demo Preview")
                      : uiText("Android App Feature")}
                  </strong>
                  <p className="muted small">
                    {demo
                      ? uiText(
                          "Try linking an account to sample UAE bank senders (ADCB with card routing, or Liv) and run the merchant-grouped backfill wizard right here.",
                        )
                      : uiText(
                          "Install the Qadr Android APK to link bank SMS senders and automatically import transactions in the background. Low-confidence SMS drafts synced from your phone appear in Captured Alerts on desktop web.",
                        )}
                  </p>
                </div>
              </div>
            )}

            <div className="sms-section-head">
              <h3>
                {uiText("Linked accounts")} ({links.length})
              </h3>
              <div className="sms-section-actions">
                {isAndroid && links.length > 0 && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => void handleCatchUpNow()}
                  >
                    <RefreshCw size={14} /> {uiText("Scan missed SMS")}
                  </button>
                )}
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !ledger.accounts.length}
                  onClick={() => startNewLink()}
                >
                  <Plus size={15} /> {uiText("Link account")}
                </button>
              </div>
            </div>

            {!links.length ? (
              <div className="sms-empty-box">
                <MessageSquareText size={24} />
                <p>
                  {uiText(
                    "No accounts linked to SMS senders yet. Link a bank account or credit card to backfill past SMS transactions and auto-track new ones.",
                  )}
                </p>
              </div>
            ) : (
              <div className="sms-link-list">
                {links.map((link) => {
                  const acc = accountById.get(link.account_id);
                  return (
                    <div
                      key={link.id}
                      className={`sms-link-card ${link.enabled ? "" : "is-paused"}`}
                    >
                      <div className="sms-link-main">
                        <div className="sms-link-title-row">
                          <strong>{acc?.name ?? uiText("Deleted account")}</strong>
                          {link.card_last4 && (
                            <span className="sms-pill">
                              <CreditCard size={12} /> ••{link.card_last4}
                            </span>
                          )}
                          <span className="sms-pill is-soft">
                            {link.auto_add_mode === "auto_high_confidence"
                              ? `Auto ≥${Math.round(link.confidence_threshold * 100)}%`
                              : uiText("Always review")}
                          </span>
                        </div>
                        <div className="small muted">
                          <Link2 size={12} style={{ verticalAlign: "-2px" }} />{" "}
                          {link.senders.join(", ")}
                          {link.bank_template ? ` · ${link.bank_template}` : ""}
                          {link.last_synced_at > 0
                            ? ` · Synced ${new Date(link.last_synced_at).toLocaleDateString()}`
                            : " · Not backfilled yet"}
                        </div>
                      </div>
                      <div className="sms-link-actions">
                        {(canReadNativeSms || demo) && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => void runHistoricalScan(link)}
                            title={uiText("Scan all historical SMS from this sender")}
                          >
                            <History size={14} /> {uiText("Backfill")}
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => void handleToggleLink(link)}
                        >
                          {link.enabled ? uiText("Pause") : uiText("Resume")}
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => startEditLink(link)}
                        >
                          {uiText("Edit")}
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          disabled={busy}
                          aria-label={uiText("Remove SMS link")}
                          onClick={() => { if (window.confirm(uiText("Remove this SMS link? Existing transactions and inbox drafts are kept."))) void handleDeleteLink(link.id); }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="sms-android-settings">
              <h4>{uiText("Android ecosystem & review settings")}</h4>
              <div className="sms-settings-buttons">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    onClose();
                    onOpenCaptureAlerts();
                  }}
                >
                  <MessageSquareText size={15} /> {uiText("Open Review Queue")}
                </button>
                {isAndroid && (
                  <>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        void platformBridge.openNotificationSettings(
                          "fuloos_tx_review",
                        )
                      }
                    >
                      <Bell size={15} /> {uiText("Review Alert Channel")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        void platformBridge.openNotificationSettings(
                          "fuloos_tx_auto",
                        )
                      }
                    >
                      <Bell size={15} /> {uiText("Auto-Added Channel")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        void platformBridge.openBatteryOptimizationSettings()
                      }
                    >
                      <BatteryCharging size={15} />{" "}
                      {perms?.ignoringBatteryOptimizations
                        ? uiText("Background unrestricted")
                        : uiText("Allow background SMS")}
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}

        {view === "link_form" && (
          <div className="sms-form">
            <label>
              {uiText("Qadr account")}
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {ledger.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.emoji ? `${a.emoji} ` : ""}
                    {a.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="sms-sender-picker">
              <div className="sms-section-head">
                <strong>{uiText("Select SMS sender(s)")}</strong>
                {(canReadNativeSms || demo) && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={loadingSenders}
                    onClick={() => void refreshSenders()}
                  >
                    <RefreshCw size={13} />{" "}
                    {loadingSenders ? uiText("Scanning…") : uiText("Refresh")}
                  </button>
                )}
              </div>

              {senders.length > 0 && (
                <div className="sms-discovered-list">
                  {senders.map((s) => {
                    const checked = selectedSenders.includes(s.normalized);
                    return (
                      <button
                        key={s.normalized}
                        type="button"
                        className={`sms-sender-option ${checked ? "is-selected" : ""}`}
                        onClick={() => toggleSender(s)}
                      >
                        <div className="sms-sender-option-top">
                          <strong>{s.address}</strong>
                          <span className="small muted">
                            {s.detectedBank ? `${s.detectedBank} · ` : ""}
                            {s.messageCount} SMS
                          </span>
                        </div>
                        <small className="muted sms-sample-line">
                          {s.sampleMasked}
                        </small>
                        {s.detectedCardLast4s.length > 0 && (
                          <div className="sms-card-tags">
                            {s.detectedCardLast4s.map((c) => (
                              <span key={c} className="sms-pill is-soft">
                                Card ••{c}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="sms-custom-sender-row">
                <input
                  type="text"
                  value={customSender}
                  placeholder={uiText("Or type a sender ID (e.g. ADCB, LIV, ENBD)")}
                  onChange={(e) => setCustomSender(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomSender();
                    }
                  }}
                />
                <button
                  type="button"
                  className="secondary"
                  onClick={addCustomSender}
                >
                  {uiText("Add")}
                </button>
              </div>

              {selectedSenders.length > 0 && (
                <div className="sms-quick-chips">
                  {selectedSenders.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="sms-chip is-active"
                      onClick={() =>
                        setSelectedSenders((prev) => prev.filter((x) => x !== s))
                      }
                    >
                      {s} ×
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="csv-grid">
              <label>
                {uiText("Card routing (optional last 4 digits)")}
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={cardLast4}
                  placeholder={uiText("All cards / leave empty")}
                  onChange={(e) =>
                    setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                />
                <span className="muted small">
                  {uiText(
                    "Split debit vs credit card alerts from the same bank sender.",
                  )}
                </span>
                {availableCardsForSelectedSenders.length > 0 && (
                  <div className="sms-quick-chips">
                    <button
                      type="button"
                      className={`sms-chip ${!cardLast4 ? "is-active" : ""}`}
                      onClick={() => setCardLast4("")}
                    >
                      {uiText("All cards")}
                    </button>
                    {availableCardsForSelectedSenders.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`sms-chip ${cardLast4 === c ? "is-active" : ""}`}
                        onClick={() => setCardLast4(c)}
                      >
                        ••{c}
                      </button>
                    ))}
                  </div>
                )}
              </label>

              <label>
                {uiText("Bank SMS template")}
                <select
                  value={bankTemplate}
                  onChange={(e) => setBankTemplate(e.target.value)}
                >
                  <option value="">{uiText("Auto-detect from sender/text")}</option>
                  {SUPPORTED_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                {uiText("When a new SMS arrives")}
                <select
                  value={autoAddMode}
                  onChange={(e) =>
                    setAutoAddMode(e.target.value as SmsAutoAddMode)
                  }
                >
                  <option value="auto_high_confidence">
                    {uiText("Auto-add high confidence, ask when unsure")}
                  </option>
                  <option value="always_review">
                    {uiText("Always ask me before adding")}
                  </option>
                </select>
              </label>

              {autoAddMode === "auto_high_confidence" && (
                <label>
                  {uiText("Auto-add confidence threshold")}: {confidencePct}%
                  <input
                    type="range"
                    min={40}
                    max={90}
                    step={5}
                    value={confidencePct}
                    onChange={(e) => setConfidencePct(Number(e.target.value))}
                  />
                  <span className="muted small">
                    {uiText(
                      "Below this confidence, Qadr sends a quick-categorize notification and syncs a draft to your Qadr account.",
                    )}
                  </span>
                </label>
              )}
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => savedGroup || entryAction ? onClose() : setView("overview")}
              >
                {uiText("Back")}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleSaveLink(false)}
              >
                {uiText("Save link only")}
              </button>
              {(canReadNativeSms || demo) && (
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void handleSaveLink(true)}
                >
                  <History size={15} /> {uiText("Save & Scan History")}
                </button>
              )}
            </div>
          </div>
        )}

        {view === "backfill" && backfillLink && (
          <div className="sms-backfill">
            {backfillScanning ? (
              <div className="sms-empty-box">
                <RefreshCw size={24} className="sms-spin" />
                <p>
                  {uiText("Scanning SMS history for")}{" "}
                  <strong>{backfillLink.senders.join(", ")}</strong>…
                  {backfillScannedCount > 0
                    ? ` (${backfillScannedCount.toLocaleString()} ${uiText("messages")})`
                    : ""}
                </p>
              </div>
            ) : backfillSummary ? (() => {
              const rescuedCount = Object.keys(rescuedByHash).length;
              const reviewCount = reviewGroups.reduce((total, group) => total + group.count, 0);
              const automaticallyActionable = backfillSummary.skippedBuckets.find(bucket => bucket.category === "unparsed")?.count ?? 0;
              const totalOutsideImport = Math.max(0, backfillSummary.skippedCount - automaticallyActionable) + backfillSummary.duplicateCount;
              const actionHashes = new Set(reviewGroups.flatMap(group => group.items.map(item => item.sms_hash)));
              const minDate = onlySinceOpeningDate ? backfillAccount?.opening_date : undefined;
              const included = [...backfillSummary.readyToImport, ...backfillSummary.lowConfidenceItems,
                ...Object.values(rescuedByHash)].filter(d => d.transaction && !d.duplicate &&
                  (!minDate || d.transaction.date >= minDate));
              const totalToInclude = included.filter(canImportSms).length;
              const totalToStage = totalToInclude;
              return (
              <>
                <div className="sms-backfill-stats">
                  <div className="sms-stat-tile">
                    <span>{uiText("Scanned")}</span>
                    <strong>{backfillSummary.totalScanned}</strong>
                  </div>
                  <div className="sms-stat-tile is-good">
                    <span>{uiText("Auto-categorised")}</span>
                    <strong>{backfillSummary.readyToImport.length}</strong>
                  </div>
                  <div className="sms-stat-tile is-warn">
                    <span>{uiText("Needs category")}</span>
                    <strong>
                      {backfillSummary.lowConfidenceItems.length + rescuedCount}
                      {rescuedCount > 0
                        ? ` (+${rescuedCount} ${uiText("rescued")})`
                        : backfillSummary.merchantGroups.length > 0
                          ? ` (${backfillSummary.merchantGroups.length} merchants)`
                          : ""}
                    </strong>
                  </div>
                  <div className="sms-stat-tile">
                    <span>{uiText("Check formats")}</span>
                    <strong>{reviewCount - rescuedCount}</strong>
                  </div>
                  <div className="sms-stat-tile">
                    <span>{uiText("Duplicates")}</span>
                    <strong>{backfillSummary.duplicateCount}</strong>
                  </div>
                </div>

                {backfillAccount && backfillSummary.oldestDate && (
                  <div className="sms-opening-box">
                    <label className="sms-checkbox-row">
                      <input
                        type="checkbox"
                        checked={onlySinceOpeningDate}
                        onChange={(e) =>
                          setOnlySinceOpeningDate(e.target.checked)
                        }
                      />
                      <span>
                        {uiText("Only import transactions on/after")}{" "}
                        <strong>{backfillAccount.name}</strong>{" "}
                        {uiText("opening date")} ({backfillAccount.opening_date})
                      </span>
                    </label>
                    {backfillSummary.latestBalanceAfter != null && (
                      <small className="muted">
                        {uiText("Latest SMS reported balance:")}{" "}
                        <strong>
                          {money(backfillSummary.latestBalanceAfter)}
                        </strong>
                        {backfillSummary.oldestDate && backfillSummary.newestDate
                          ? ` · Range: ${backfillSummary.oldestDate} to ${backfillSummary.newestDate}`
                          : ""}
                      </small>
                    )}
                  </div>
                )}

                {reviewGroups.length > 0 && <section className="sms-skip-breakdown">
                  <h4>{uiText("Check transaction formats")}</h4>
                  <p className="muted small">{uiText("Select matching transactions together, or teach Qadr when the amount, merchant or transfer details are unclear.")}</p>
                  {reviewGroups.map(group => {
                    const ready = group.items.filter(row => row.label === "Ready").map(row => row.d);
                    const samples = group.items.filter(row => row.label === "Needs amount or format review" && backfillRawByHash[row.sms_hash])
                      .map(({ body, sender, received_at, sms_hash }) => ({ body, sender, received_at, sms_hash }));
                    const selected = ready.filter(d => rescuedByHash[d.smsHash]).length;
                    const first = group.items[0];
                    const formatLabel = first.d.warnings?.includes("ambiguous_dib_debit")
                      ? /\btransfer\b/i.test(first.body) ? "Transfer details to verify"
                        : /\b(?:fee|charge|commission|vat)\b/i.test(first.body) ? "Fee details to verify"
                          : "Debit details to verify"
                      : first.d.transaction?.payee || (ready.length ? "Recognised format" : "Unrecognised format");
                    const counts = new Map<string, number>();
                    for (const row of group.items) counts.set(row.label, (counts.get(row.label) ?? 0) + 1);
                    return <article key={group.cluster_hash} className="sms-format-review">
                      <strong>{uiText(formatLabel)}</strong>
                      <p className="muted small">{group.sender_display} · {group.count} {uiText("messages")}</p>
                      {group.items[0].d.warnings?.includes("ambiguous_dib_debit") && <p className="muted">{uiText("Money left the account. Confirm what it was for before importing.")}</p>}
                      <p>{[...counts].map(([label, count]) => count + " " + label.toLowerCase()).join(" · ")}</p>
                      {ready.length > 0 && <button type="button" className="secondary" onClick={() => selectRescues(ready, selected !== ready.length)}>
                        {selected === ready.length ? "Clear selection" : "Select " + ready.length + " ready"} ({selected} selected)
                      </button>}
                      {onTeach && backfillAccount && samples.length > 0 && <button type="button" className="secondary"
                        onClick={() => onTeach({...samples[0], samples, accountId: backfillAccount.id, currency: backfillAccount.currency ?? "AED"})}>Teach Qadr</button>}
                      <details><summary>{uiText("Preview messages")}</summary>
                        {group.items.slice(0, 5).map(({ d, label, body }, i) => <div key={i} className="sms-format-sample">
                          <strong>{label}</strong> {d.skipReason}
                          {label === "Ready" && d.transaction && <label className="sms-checkbox-row">
                            <input type="checkbox" checked={Boolean(rescuedByHash[d.smsHash])} onChange={e => selectRescues([d], e.target.checked)} />
                            {money(d.transaction.amount, d.accountCurrency)} · {d.transaction.date} · {d.transaction.payee}
                          </label>}
                          <p>{body}</p>
                        </div>)}
                        {group.count > 5 && <small className="muted">{uiText("Showing the first 5 examples of this format.")}</small>}
                      </details>
                    </article>;
                  })}
                </section>}

                {totalOutsideImport > 0 && <details className="sms-skip-breakdown">
                  <summary>{totalOutsideImport} {uiText("duplicates and other excluded messages")}</summary>
                  <p className="muted small">{uiText("Unskip individual messages or a whole category to review again. Only verified transactions can be selected for import.")}</p>
                  {backfillSummary.skippedBuckets.filter(bucket => bucket.category !== "unparsed").map(bucket => {
                    const key = bucket.category;
                    const allowed = key !== "other_card" && key !== "unlinked_sender";
                    const open = openSkipBuckets.has(key);
                    const count = bucket.decisions.filter(row => requestedReview.has(skipReviewKey(row))).length;
                    const all = count === bucket.count;
                    const limit = skipLimits[key] ?? 12;
                    return <details className="sms-skip-category" key={key} onToggle={event => {
                      const expanded = event.currentTarget.open;
                      setOpenSkipBuckets(previous => {
                        if (previous.has(key) === expanded) return previous;
                        const next = new Set(previous);
                        if (expanded) next.add(key);
                        else next.delete(key);
                        return next;
                      });
                    }}>
                      <summary>{bucket.count} {uiText(bucket.pluralLabel)}{count > 0 && ` · ${count} ${uiText("marked for review")}`}</summary>
                      {open && <div>
                        {allowed && <label className="sms-checkbox-row">
                          <input type="checkbox" checked={all} ref={node => { if (node) node.indeterminate = count > 0 && !all; }}
                            onChange={event => requestSkippedReview(bucket.decisions, event.target.checked)} />
                          {uiText("Unskip category for review")}
                        </label>}
                        {bucket.decisions.slice(0, limit).map((decision, index) => {
                          const marked = requestedReview.has(skipReviewKey(decision));
                          const actionable = !decision.duplicate && actionHashes.has(decision.smsHash);
                          const raw = backfillRawByHash[decision.smsHash];
                          const safe = raw ? backfillReviewBody(raw.body) : "";
                          return <div key={decision.smsHash + ":" + index} className="sms-format-sample">
                            <label className="sms-checkbox-row">
                              <input type="checkbox" disabled={!allowed} checked={marked}
                                onChange={event => requestSkippedReview([decision], event.target.checked)} />
                              <span>{uiText("Unskip for review")} · {decision.sender} · {new Date(decision.timestampMs).toLocaleString()}</span>
                            </label>
                            {safe ? <p>{maskForDisplay(safe)}</p> :
                              <p className="muted">{uiText("Verification or unavailable message body hidden.")}</p>}
                            {marked && <p role="status">{actionable
                              ? uiText("Added to Check transaction formats above.")
                              : key === "duplicate"
                                ? uiText(decision.warnings?.includes("possible_duplicate")
                                  ? "Still excluded: compare the possible match in Activity before recording it separately."
                                  : "Still excluded: this message matches an existing record.")
                                : uiText("Still excluded: no safe transaction amount and format could be verified.")}</p>}
                          </div>;
                        })}
                        {bucket.count > limit && <button type="button" className="secondary"
                          onClick={() => setSkipLimits(previous => ({ ...previous, [key]: limit + 12 }))}>{uiText("Show more messages")}</button>}
                      </div>}
                    </details>;
                  })}
                </details>}
                {backfillSummary.lowConfidenceItems.some(d => !canImportSms(d)) && <p role="status">Rows with a missing amount or possible duplicate are excluded from ledger import. Review missing amounts in Triage Inbox.</p>}
                {backfillSummary.merchantGroups.length > 0 && (
                  <div className="sms-merchant-review">
                    <h4>
                      {uiText(
                        "Categorise unfamiliar merchants once (applies to every matching SMS)",
                      )}
                    </h4>
                    <div className="sms-merchant-list">
                      {backfillSummary.merchantGroups.map((g) => {
                        const selectedCat = groupCategories[g.key] ?? "";
                        return (
                          <div key={g.key} className="sms-merchant-card">
                            <div className="sms-merchant-head">
                              <div>
                                <strong>{g.merchantDisplay}</strong>
                                <small className="muted">
                                  {g.count}{" "}
                                  {g.count === 1 ? "SMS" : "SMSes"} ·{" "}
                                  {money(-g.totalFils)} · Latest {g.sampleDate}
                                </small>
                              </div>
                              <select
                                value={selectedCat}
                                onChange={(e) =>
                                  setGroupCategories((prev) => ({
                                    ...prev,
                                    [g.key]: e.target.value,
                                  }))
                                }
                              >
                                <option value="">
                                  {uiText("Leave uncategorised")}
                                </option>
                                {ledger.categories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.emoji ? `${c.emoji} ` : ""}
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {g.topSuggestions.length > 0 && (
                              <div className="sms-quick-chips">
                                {g.topSuggestions.map((s) => (
                                  <button
                                    key={s.category_id}
                                    type="button"
                                    className={`sms-chip ${selectedCat === s.category_id ? "is-active" : ""}`}
                                    onClick={() =>
                                      setGroupCategories((prev) => ({
                                        ...prev,
                                        [g.key]: s.category_id,
                                      }))
                                    }
                                  >
                                    {s.name} ({Math.round(s.confidence * 100)}%)
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {backfillUnparsedSummary && (
                  <p className="notice" style={{ margin: "10px 0 0" }}>
                    {backfillUnparsedSummary.messages}{" "}
                    {uiText("unparsed messages across")}{" "}
                    <strong>
                      {backfillUnparsedSummary.clusters}{" "}
                      {backfillUnparsedSummary.clusters === 1
                        ? uiText("format")
                        : uiText("formats")}
                    </strong>{" "}
                    {uiText(
                      "were saved locally on this device (open Couldn't read or Inbox → Unparsed Formats to teach them once).",
                    )}
                  </p>
                )}

                {importProgress && (
                  <p className="notice">
                    {uiText("Processing transactions…")} {importProgress.done} /{" "}
                    {importProgress.total}
                  </p>
                )}

                <div
                  className="modal-actions"
                  style={{ flexWrap: "wrap", gap: "8px" }}
                >
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => savedGroup || entryAction ? onClose() : setView("overview")}
                  >
                    {uiText("Back")}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || totalToInclude === 0}
                    onClick={() => void handleCommitBackfill(true)}
                    title={uiText(
                      "Import everything into the ledger immediately with no categories, then sort later in Inbox → Uncategorised",
                    )}
                  >
                    <Upload size={15} /> {uiText("Import all as Uncategorised")}
                  </button>
                  {onStageToInbox ? (
                    <>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy || totalToInclude === 0}
                        onClick={() => void handleCommitBackfill(false)}
                      >
                        <Check size={15} /> {uiText("Import now")}
                      </button>
                      <button
                        type="button"
                        className="primary"
                        disabled={busy || totalToStage === 0}
                        onClick={() => void handleStageBackfillToInbox()}
                      >
                        <Inbox size={15} /> {uiText("Send")} {totalToStage}{" "}
                        {uiText("to Triage Inbox")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || totalToInclude === 0}
                      onClick={() => void handleCommitBackfill(false)}
                    >
                      <Check size={15} /> {uiText("Import")} {totalToInclude}{" "}
                      {uiText("transactions")}
                    </button>
                  )}
                </div>
                {onOpenTriageInbox && statusMsg && (
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "6px" }}>
                    <button
                      type="button"
                      className="primary compact-btn"
                      onClick={() => {
                        onClose();
                        onOpenTriageInbox();
                      }}
                    >
                      <Inbox size={14} /> {uiText("Open Triage Inbox")}
                    </button>
                  </div>
                )}
              </>
              );
            })() : entryAction && statusMsg ? (
              <div className="sms-footer-actions">
                <button type="button" className="secondary" onClick={onClose}>{uiText("Back to Bank Links")}</button>
                {onOpenTriageInbox && <button type="button" className="primary" onClick={() => {
                  onClose();
                  onOpenTriageInbox();
                }}>{uiText("Open Triage Inbox")}</button>}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </dialog>
  );
}
