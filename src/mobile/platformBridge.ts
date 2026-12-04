import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { maskForDisplay } from "../ledger/sms.ts";
import {
  detectBankForSenderOrText,
  extractCardLast4,
  normalizeSender,
  type DiscoveredSmsSender,
  type SmsAccountLink,
} from "./smsLinks.ts";
import {
  deleteWebLearnedTemplate,
  listWebLearnedTemplates,
  recordWebLearnedTemplateHit,
  saveWebLearnedTemplate,
} from "../sms/learnedStore.ts";
import type { LearnedTemplate } from "../sms/types.ts";
import type { RawNativeSms, SmsEngineContext } from "./smsPipeline.ts";

export type PlatformKind = "android" | "ios" | "web";
export type BuildFlavor = "direct" | "play" | "web";

export interface SmsPermissionStatus {
  readSms: boolean;
  receiveSms: boolean;
  postNotifications: boolean;
  ignoringBatteryOptimizations: boolean;
  supportsDirectSms: boolean;
  buildFlavor: BuildFlavor;
  isDebugBuild?: boolean;
}

/** Local-only unparsed SMS entry stored strictly on-device (never synced to Supabase). */
export interface UnparsedSmsItem {
  id: number;
  sender: string;
  received_at: string;
  sms_hash: string;
  body: string;
  created_at: number;
  dismissed: boolean;
}

export interface InboxDryRunSenderStats {
  sender: string;
  total: number;
  parsed: number;
  review: number;
  unparsed: number;
  skipped: number;
}

export interface NativeDeepLinkEvent {
  action: "open_review" | "open_transaction" | "open_sms_settings";
  alertId?: string;
  transactionId?: string;
}

/**
 * How the background SMS workers sign in to the backend.
 * PocketBase: the WebView pushes its token. Supabase: the workers share supabase-js's
 * session through native storage, so only the project details are registered.
 */
export type NativeAuthRegistration =
  | { backend: "pocketbase"; url: string; token: string; userId: string }
  | {
      backend: "supabase";
      url: string;
      anonKey: string;
      storageKey: string;
      userId: string;
    };

export interface NativeSmsProcessedEvent {
  action: "auto_add" | "needs_review";
  transactionId?: string;
  alertId?: string;
  accountId?: string;
}

interface FuloosSmsPluginInterface {
  getPermissionStatus(): Promise<SmsPermissionStatus>;
  requestSmsPermissions(): Promise<SmsPermissionStatus>;
  listSmsSenders(): Promise<{ senders: DiscoveredSmsSender[] }>;
  readHistoricalSms(options: {
    senders: string[];
    sinceTimestampMs?: number;
    limit?: number;
    offset?: number;
  }): Promise<{ messages: RawNativeSms[]; total: number; hasMore: boolean }>;
  getLinks(options?: {
    ownerKey?: string;
  }): Promise<{ links: SmsAccountLink[] }>;
  saveLinks(options: {
    links: SmsAccountLink[];
    ownerKey?: string;
  }): Promise<{ ok: boolean }>;
  syncEngineContext(options: {
    contextJson: string;
    ownerKey?: string;
  }): Promise<{ ok: boolean }>;
  syncAuthSession(options: NativeAuthRegistration): Promise<{ ok: boolean }>;
  clearAuthSession(): Promise<{ ok: boolean }>;
  authStorageGetItem(options: {
    key: string;
  }): Promise<{ value: string | null }>;
  authStorageSetItem(options: {
    key: string;
    value: string;
  }): Promise<{ ok: boolean }>;
  authStorageRemoveItem(options: { key: string }): Promise<{ ok: boolean }>;
  getPendingAuthCallback(): Promise<{ url: string | null }>;
  getHandledSmsHashes(options: { ownerKey?: string }): Promise<{ hashes: string[] }>;
  markHashesProcessed(options: {
    ownerKey?: string;
    entries: Array<{
      smsHash: string;
      androidSmsId?: string;
      accountId?: string;
      transactionId?: string;
      status: string;
    }>;
  }): Promise<{ ok: boolean }>;
  getUnparsedSms(options?: {
    ownerKey?: string;
  }): Promise<{ items: UnparsedSmsItem[] }>;
  dismissUnparsedSms(options: {
    smsHash?: string;
    id: number;
    ownerKey?: string;
  }): Promise<{ ok: boolean }>;
  insertUnparsedSmsBatch(options: {
    ownerKey?: string;
    items: Array<{
      sender: string;
      received_at: string;
      sms_hash: string;
      body: string;
    }>;
  }): Promise<{ inserted: number }>;
  getLearnedTemplates(options?: {
    ownerKey?: string;
  }): Promise<{ templates: LearnedTemplate[] }>;
  saveLearnedTemplate(options: {
    template: LearnedTemplate;
    ownerKey?: string;
  }): Promise<{ ok: boolean }>;
  deleteLearnedTemplate(options: {
    id: string;
    ownerKey?: string;
  }): Promise<{ ok: boolean }>;
  recordTemplateHit(options: {
    id: string;
    ownerKey?: string;
  }): Promise<{ ok: boolean }>;
  runInboxDryRun(options?: {
    ownerKey?: string;
  }): Promise<{ supported: boolean; senders: InboxDryRunSenderStats[] }>;
  triggerCatchUpSync(): Promise<{ enqueued: boolean }>;
  openNotificationSettings(options?: { channelId?: string }): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  isBiometricAvailable(): Promise<{ available: boolean }>;
  authenticateBiometric(options: {
    title: string;
    subtitle?: string;
  }): Promise<{ authenticated: boolean }>;
  getPendingDeepLink(): Promise<{ event: NativeDeepLinkEvent | null }>;
  addListener(
    eventName: "deepLink",
    listenerFunc: (event: NativeDeepLinkEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "authCallback",
    listenerFunc: (event: { url: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "smsProcessed",
    listenerFunc: (event: NativeSmsProcessedEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const FuloosSmsNative = registerPlugin<FuloosSmsPluginInterface>("FuloosSms");

const WEB_LINKS_STORAGE_KEY = "fuloos.mobile.smsLinks.v1";

/** Realistic UAE bank SMS samples used ONLY in demo mode on web so the linking & backfill workflow can be previewed end-to-end. */
const DEMO_SAMPLE_SMS: RawNativeSms[] = [
  {
    id: "demo-1",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 12,
    body: "AED 48.50 spent on your ADCB Card XX4512 at TALABAT, DUBAI-AE on 07/11/2026. Avl Bal is AED 4,210.50.",
  },
  {
    id: "demo-2",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 10,
    body: "AED 32.00 spent on your ADCB Card XX4512 at BOON SPECIALTY COFFEE, DUBAI-AE on 09/11/2026. Avl Bal is AED 4,178.50.",
  },
  {
    id: "demo-3",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 8,
    body: "AED 29.00 spent on your ADCB Card XX4512 at BOON SPECIALTY COFFEE, DUBAI-AE on 11/11/2026. Avl Bal is AED 4,149.50.",
  },
  {
    id: "demo-4",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 6,
    body: "AED 184.25 spent on your ADCB Card XX8891 at CARREFOUR, DUBAI-AE on 13/11/2026. Avl Bal is AED 12,400.00.",
  },
  {
    id: "demo-5",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 5,
    body: "Your OTP for ADCB online payment is 482910. Do not share it with anyone.",
  },
  {
    id: "demo-5b",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 4.5,
    body: "Exclusive offer! Enjoy 20% cashback on dining this weekend with your ADCB Card. Apply now at adcb.example/promo.",
  },
  {
    id: "demo-5c",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 4.2,
    body: "Your ADCB Card XX4512 transaction of AED 195.00 at SAMPLE ELECTRONICS was declined due to incorrect PIN.",
  },
  {
    id: "demo-5d",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 3.8,
    body: "Your ADCB Card XX4512 monthly summary is ready. Avl Bal is AED 4,064.50.",
  },
  {
    id: "demo-5e",
    sender: "ADCB",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 3.5,
    body: "AED 85.00 spent on your ADCB Card XX4512 at SAMPLE REWARDS CAFE, DUBAI-AE on 12/11/2026. Ref OTP-9921. Avl Bal is AED 4,064.50.",
  },
  {
    id: "demo-6",
    sender: "Liv",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 4,
    body: "Purchase of AED 142.00 with Debit Card ending 3319 at ENOC 1042, DUBAI. Avl Bal is AED 3,890.00.",
  },
  {
    id: "demo-7",
    sender: "Liv",
    timestampMs: Date.now() - 1000 * 60 * 60 * 24 * 2,
    body: "Purchase of AED 76.00 with Debit Card ending 3319 at AL MARWA ROASTERY, SHARJAH. Avl Bal is AED 3,814.00.",
  },
];

function linksStorageKey(ownerKey?: string): string {
  return ownerKey
    ? `${WEB_LINKS_STORAGE_KEY}:${ownerKey}`
    : WEB_LINKS_STORAGE_KEY;
}

function readLocalLinks(ownerKey?: string): SmsAccountLink[] {
  try {
    const raw = window.localStorage.getItem(linksStorageKey(ownerKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SmsAccountLink[]) : [];
  } catch {
    return [];
  }
}

function writeLocalLinks(links: SmsAccountLink[], ownerKey?: string): void {
  try {
    window.localStorage.setItem(
      linksStorageKey(ownerKey),
      JSON.stringify(links),
    );
  } catch {
    /* ignore storage quota errors */
  }
}

function summarizeSampleSenders(
  messages: RawNativeSms[],
): DiscoveredSmsSender[] {
  const bySender = new Map<
    string,
    {
      address: string;
      count: number;
      latestTimestamp: number;
      latestBody: string;
      cards: Set<string>;
    }
  >();
  for (const m of messages) {
    const norm = normalizeSender(m.sender);
    if (!norm) continue;
    const card = extractCardLast4(m.body, null);
    const existing = bySender.get(norm);
    if (existing) {
      existing.count++;
      if (m.timestampMs > existing.latestTimestamp) {
        existing.latestTimestamp = m.timestampMs;
        existing.latestBody = m.body;
      }
      if (card) existing.cards.add(card);
    } else {
      const cards = new Set<string>();
      if (card) cards.add(card);
      bySender.set(norm, {
        address: m.sender,
        count: 1,
        latestTimestamp: m.timestampMs,
        latestBody: m.body,
        cards,
      });
    }
  }
  return [...bySender.entries()].map(([normalized, info]) => ({
    address: info.address,
    normalized,
    messageCount: info.count,
    latestTimestamp: info.latestTimestamp,
    sampleMasked: maskForDisplay(info.latestBody).slice(0, 120),
    detectedBank: detectBankForSenderOrText(info.address, info.latestBody),
    detectedCardLast4s: [...info.cards].sort(),
  }));
}

export function getPlatform(): PlatformKind {
  const p = Capacitor.getPlatform();
  if (p === "android" || p === "ios") return p;
  return "web";
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export const platformBridge = {
  getPlatform,
  isNativePlatform,

  async getPermissionStatus(): Promise<SmsPermissionStatus> {
    if (!isNativePlatform() || getPlatform() !== "android") {
      return {
        readSms: false,
        receiveSms: false,
        postNotifications: false,
        ignoringBatteryOptimizations: false,
        supportsDirectSms: false,
        buildFlavor: "web",
      };
    }
    try {
      return await FuloosSmsNative.getPermissionStatus();
    } catch {
      return {
        readSms: false,
        receiveSms: false,
        postNotifications: false,
        ignoringBatteryOptimizations: false,
        supportsDirectSms: false,
        buildFlavor: "play",
      };
    }
  },

  async requestSmsPermissions(): Promise<SmsPermissionStatus> {
    if (!isNativePlatform() || getPlatform() !== "android") {
      return this.getPermissionStatus();
    }
    return FuloosSmsNative.requestSmsPermissions();
  },

  async listSmsSenders(demoFallback = false): Promise<DiscoveredSmsSender[]> {
    if (isNativePlatform() && getPlatform() === "android") {
      const res = await FuloosSmsNative.listSmsSenders();
      return res.senders ?? [];
    }
    return demoFallback ? summarizeSampleSenders(DEMO_SAMPLE_SMS) : [];
  },

  async readHistoricalSms(
    senders: string[],
    options: {
      sinceTimestampMs?: number;
      limit?: number;
      offset?: number;
      demoFallback?: boolean;
    } = {},
  ): Promise<{ messages: RawNativeSms[]; total: number; hasMore: boolean }> {
    if (isNativePlatform() && getPlatform() === "android") {
      return FuloosSmsNative.readHistoricalSms({
        senders,
        sinceTimestampMs: options.sinceTimestampMs ?? 0,
        limit: options.limit ?? 500,
        offset: options.offset ?? 0,
      });
    }
    if (!options.demoFallback) {
      return { messages: [], total: 0, hasMore: false };
    }
    const norm = new Set(senders.map(normalizeSender));
    const filtered = DEMO_SAMPLE_SMS.filter(
      (m) =>
        norm.has(normalizeSender(m.sender)) &&
        (!options.sinceTimestampMs || m.timestampMs > options.sinceTimestampMs),
    );
    return { messages: filtered, total: filtered.length, hasMore: false };
  },

  async getLinks(ownerKey?: string): Promise<SmsAccountLink[]> {
    if (
      isNativePlatform() &&
      getPlatform() === "android" &&
      ownerKey !== "demo"
    ) {
      try {
        const res = await FuloosSmsNative.getLinks({ ownerKey });
        return res.links ?? [];
      } catch {
        return readLocalLinks(ownerKey);
      }
    }
    return readLocalLinks(ownerKey);
  },

  async saveLinks(links: SmsAccountLink[], ownerKey?: string): Promise<void> {
    writeLocalLinks(links, ownerKey);
    if (
      isNativePlatform() &&
      getPlatform() === "android" &&
      ownerKey !== "demo"
    ) {
      await FuloosSmsNative.saveLinks({ links, ownerKey });
    }
  },

  async syncEngineContext(
    ctx: SmsEngineContext,
    ownerKey?: string,
  ): Promise<void> {
    if (!isNativePlatform() || getPlatform() !== "android") return;
    try {
      await FuloosSmsNative.syncEngineContext({
        contextJson: JSON.stringify(ctx),
        ownerKey,
      });
    } catch {
      /* non-fatal if plugin unavailable */
    }
  },

  async syncAuthSession(registration: NativeAuthRegistration): Promise<void> {
    if (!isNativePlatform() || getPlatform() !== "android") return;
    try {
      await FuloosSmsNative.syncAuthSession(registration);
    } catch {
      /* ignore */
    }
  },

  /** True where supabase-js should keep its session in native secure storage. */
  hasNativeAuthStorage(): boolean {
    return isNativePlatform() && getPlatform() === "android";
  },

  async authStorageGetItem(key: string): Promise<string | null> {
    const res = await FuloosSmsNative.authStorageGetItem({ key });
    return res.value ?? null;
  },

  async authStorageSetItem(key: string, value: string): Promise<void> {
    await FuloosSmsNative.authStorageSetItem({ key, value });
  },

  async authStorageRemoveItem(key: string): Promise<void> {
    await FuloosSmsNative.authStorageRemoveItem({ key });
  },

  async getPendingAuthCallback(): Promise<string | null> {
    if (!isNativePlatform() || getPlatform() !== "android") return null;
    try {
      const res = await FuloosSmsNative.getPendingAuthCallback();
      return res.url ?? null;
    } catch {
      return null;
    }
  },

  async onAuthCallback(
    handler: (url: string) => void,
  ): Promise<PluginListenerHandle | null> {
    if (!isNativePlatform() || getPlatform() !== "android") return null;
    return FuloosSmsNative.addListener("authCallback", (ev) => handler(ev.url));
  },

  async clearAuthSession(): Promise<void> {
    if (!isNativePlatform() || getPlatform() !== "android") return;
    try {
      await FuloosSmsNative.clearAuthSession();
    } catch {
      /* ignore */
    }
  },

  async getHandledSmsHashes(ownerKey?: string): Promise<string[]> {
    if (!isNativePlatform() || getPlatform() !== "android") return [];
    return (await FuloosSmsNative.getHandledSmsHashes({ ownerKey })).hashes;
  },

  async markHashesProcessed(
    entries: Array<{
      smsHash: string;
      androidSmsId?: string;
      accountId?: string;
      transactionId?: string;
      status: string;
    }>,
    ownerKey?: string,
  ): Promise<void> {
    if (!isNativePlatform() || getPlatform() !== "android" || !entries.length) {
      return;
    }
    try {
      await FuloosSmsNative.markHashesProcessed({ entries, ownerKey });
    } catch {
      /* ignore */
    }
  },

  async triggerCatchUpSync(): Promise<boolean> {
    if (!isNativePlatform() || getPlatform() !== "android") return false;
    try {
      const res = await FuloosSmsNative.triggerCatchUpSync();
      return Boolean(res.enqueued);
    } catch {
      return false;
    }
  },

  async openNotificationSettings(channelId?: string): Promise<void> {
    if (!isNativePlatform() || getPlatform() !== "android") return;
    await FuloosSmsNative.openNotificationSettings({ channelId });
  },

  async openBatteryOptimizationSettings(): Promise<void> {
    if (!isNativePlatform() || getPlatform() !== "android") return;
    await FuloosSmsNative.openBatteryOptimizationSettings();
  },

  async isBiometricAvailable(): Promise<boolean> {
    if (!isNativePlatform()) return false;
    try {
      const res = await FuloosSmsNative.isBiometricAvailable();
      return Boolean(res.available);
    } catch {
      return false;
    }
  },

  async authenticateBiometric(
    title: string,
    subtitle?: string,
  ): Promise<boolean> {
    if (!isNativePlatform()) return false;
    try {
      const res = await FuloosSmsNative.authenticateBiometric({
        title,
        subtitle,
      });
      return Boolean(res.authenticated);
    } catch {
      return false;
    }
  },

  async getPendingDeepLink(): Promise<NativeDeepLinkEvent | null> {
    if (!isNativePlatform() || getPlatform() !== "android") return null;
    try {
      const res = await FuloosSmsNative.getPendingDeepLink();
      return res.event ?? null;
    } catch {
      return null;
    }
  },

  async onDeepLink(
    handler: (event: NativeDeepLinkEvent) => void,
  ): Promise<PluginListenerHandle | null> {
    if (!isNativePlatform() || getPlatform() !== "android") return null;
    return FuloosSmsNative.addListener("deepLink", handler);
  },

  async getUnparsedSms(
    ownerKey?: string,
    demoFallback = false,
  ): Promise<UnparsedSmsItem[]> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        const res = await FuloosSmsNative.getUnparsedSms({ ownerKey });
        return res.items ?? [];
      } catch {
        return [];
      }
    }
    if (!demoFallback) return [];
    const dismissedRaw = window.localStorage.getItem("fuloos.demo.dismissedUnparsed");
    const dismissed = new Set<number>(
      dismissedRaw ? (JSON.parse(dismissedRaw) as number[]) : [],
    );
    const demoItems: UnparsedSmsItem[] = [
      {
        id: 1,
        sender: "SAMPLE BANK",
        received_at: "2026-11-12T08:40:00.000Z",
        sms_hash: "demo-unparsed-1",
        body: "SAMPLE BANK Alert: Card *0000 movement 74.50 AED | Ref: SAMPLE ROASTERY | 12-11-2026",
        created_at: Date.parse("2026-11-12T08:40:00.000Z"),
        dismissed: false,
      },
      {
        id: 2,
        sender: "SAMPLE BANK",
        received_at: "2026-11-13T11:20:00.000Z",
        sms_hash: "demo-unparsed-1b",
        body: "SAMPLE BANK Alert: Card *0000 movement 118.00 AED | Ref: SAMPLE PHARMACY | 13-11-2026",
        created_at: Date.parse("2026-11-13T11:20:00.000Z"),
        dismissed: false,
      },
      {
        id: 3,
        sender: "DIB",
        received_at: "2026-11-11T14:15:00.000Z",
        sms_hash: "demo-unparsed-2",
        body: "Your DIB A/C No. 0XX-XXXXXXX-01 Available Balance as of 11-NOV-2026 is AED 20,899.50.",
        created_at: Date.parse("2026-11-11T14:15:00.000Z"),
        dismissed: false,
      },
    ];
    return demoItems.filter((item) => !dismissed.has(item.id));
  },

  async insertUnparsedSmsBatch(
    items: Array<{
      sender: string;
      received_at: string;
      sms_hash: string;
      body: string;
    }>,
    ownerKey?: string,
  ): Promise<number> {
    if (!items.length) return 0;
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        const res = await FuloosSmsNative.insertUnparsedSmsBatch({
          ownerKey,
          items,
        });
        return Number(res.inserted ?? 0);
      } catch {
        return 0;
      }
    }
    return 0;
  },

  async finishTaughtSms(hash: string, demoId: number | undefined, ownerKey: string, demo: boolean): Promise<boolean> {
    if (demo) return demoId === undefined || this.dismissUnparsedSms(demoId, ownerKey, true);
    if (isNativePlatform() && getPlatform() === "android") {
      return (await FuloosSmsNative.dismissUnparsedSms({ id: 0, smsHash: hash, ownerKey })).ok;
    }
    return true;
  },

  async dismissUnparsedSms(
    id: number,
    ownerKey?: string,
    demoFallback = false,
  ): Promise<boolean> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        const res = await FuloosSmsNative.dismissUnparsedSms({ id, ownerKey });
        return Boolean(res.ok);
      } catch {
        return false;
      }
    }
    if (!demoFallback) return false;
    try {
      const key = "fuloos.demo.dismissedUnparsed";
      const prev = JSON.parse(window.localStorage.getItem(key) || "[]") as number[];
      if (!prev.includes(id)) prev.push(id);
      window.localStorage.setItem(key, JSON.stringify(prev));
      return true;
    } catch {
      return false;
    }
  },

  async runInboxDryRun(
    ownerKey?: string,
    demoFallback = false,
  ): Promise<{ supported: boolean; senders: InboxDryRunSenderStats[] }> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        return await FuloosSmsNative.runInboxDryRun({ ownerKey });
      } catch {
        return { supported: false, senders: [] };
      }
    }
    if (!demoFallback) return { supported: false, senders: [] };
    return {
      supported: true,
      senders: [
        { sender: "ADCB", total: 14, parsed: 11, review: 2, unparsed: 0, skipped: 1 },
        { sender: "LIV", total: 9, parsed: 7, review: 1, unparsed: 0, skipped: 1 },
        { sender: "DIB", total: 8, parsed: 6, review: 1, unparsed: 1, skipped: 0 },
      ],
    };
  },

  async getLearnedTemplates(ownerKey?: string): Promise<LearnedTemplate[]> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        const res = await FuloosSmsNative.getLearnedTemplates({ ownerKey });
        return Array.isArray(res.templates) ? res.templates : [];
      } catch {
        return [];
      }
    }
    return listWebLearnedTemplates(ownerKey || "default");
  },

  async saveLearnedTemplate(
    template: LearnedTemplate,
    ownerKey?: string,
  ): Promise<boolean> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        const res = await FuloosSmsNative.saveLearnedTemplate({
          template,
          ownerKey,
        });
        return Boolean(res.ok);
      } catch {
        return false;
      }
    }
    await saveWebLearnedTemplate(ownerKey || "default", template);
    return true;
  },

  async deleteLearnedTemplate(
    id: string,
    ownerKey?: string,
  ): Promise<boolean> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        const res = await FuloosSmsNative.deleteLearnedTemplate({
          id,
          ownerKey,
        });
        return Boolean(res.ok);
      } catch {
        return false;
      }
    }
    return deleteWebLearnedTemplate(ownerKey || "default", id);
  },

  async recordTemplateHit(id: string, ownerKey?: string): Promise<void> {
    if (isNativePlatform() && getPlatform() === "android") {
      try {
        await FuloosSmsNative.recordTemplateHit({ id, ownerKey });
      } catch {
        /* ignore */
      }
      return;
    }
    await recordWebLearnedTemplateHit(ownerKey || "default", id);
  },

  async onSmsProcessed(
    handler: (event: NativeSmsProcessedEvent) => void,
  ): Promise<PluginListenerHandle | null> {
    if (!isNativePlatform() || getPlatform() !== "android") return null;
    return FuloosSmsNative.addListener("smsProcessed", handler);
  },
};
