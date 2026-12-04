/* Structural skeleton clustering for unparsed SMS messages (Stage 2).
   Collapses dozens or hundreds of unrecognised bank alerts into ~3-5 unique
   sentence shapes so users only need to teach each format once.
   Pure TypeScript, sandbox-safe (no DOM, React, Node, or i18n imports). */
import { isSupportedCurrency } from "../currency.ts";
import { normalizeSender } from "../mobile/smsLinks.ts";
import { sha256Hex } from "./hash.ts";
import { normalizeUniversalText } from "./universal.ts";

export interface UnparsedSmsLike {
  id?: number;
  sender: string;
  received_at: string;
  sms_hash: string;
  body: string;
}

export interface UnparsedSmsCluster<T extends UnparsedSmsLike = UnparsedSmsLike> {
  cluster_hash: string;
  sender_norm: string;
  sender_display: string;
  skeleton_preview: string;
  count: number;
  newest_received_at: string;
  sample_bodies: string[];
  items: T[];
}

const DATE_RE =
  /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.](?:\d{1,2}|[A-Za-z]{3})[-/.]\d{2,4}|\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})\b/g;
const TIME_RE = /\b(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s*[AP]M)?\b/gi;
const CARD_RE =
  /(?:[X*\u2022•]{2,}[- ]?\d{2,4}|\*\d{4}\b|\b\d[X*]{2,}[-X*]+\d{2,4}\b|\b[X*]{4,}\d{2,4}\b)/gi;
const NUMBER_RE = /\b\d{1,3}(?:,\d{3})*(?:\.\d{1,3})?\b|\b\d+(?:\.\d{1,3})?\b/g;

/**
 * Replace dynamic tokens (dates, times, card masks, currency codes, numbers)
 * with typed placeholders to produce a stable structural shape for clustering.
 */
export function skeletonizeUnparsedBody(rawBody: string): string {
  let s = normalizeUniversalText(rawBody);
  s = s.replace(/\b(dear|hello)\s+[\p{L}\p{M}'’ -]{1,80}(?=[,:])/giu, "$1 {TEXT}");
  s = s.replace(DATE_RE, "{DATE}");
  s = s.replace(TIME_RE, "{TIME}");
  s = s.replace(CARD_RE, "{CARD}");
  // Replace glued currency+number like AED45.00 or £12.50
  s = s.replace(
    /(?<![A-Za-z])([A-Z]{3}|[€£₹$])(\d{1,3}(?:,\d{3})*(?:\.\d{1,3})?|\d+(?:\.\d{1,3})?)(?![A-Za-z0-9_])/g,
    (full, cur: string) =>
      cur.length === 1 || isSupportedCurrency(cur) ? "{CUR} {NUM}" : full,
  );
  s = s.replace(NUMBER_RE, "{NUM}");
  s = s.replace(/\b([A-Z]{3})\b/g, (m, code: string) =>
    isSupportedCurrency(code) ? "{CUR}" : m,
  );
  // Collapse variable merchant/ref phrases after common delimiters so same-format
  // alerts with different merchants still land in the same cluster.
  s = s.replace(
    /(\b(?:at|@|ref|merchant|payee|beneficiary|towards|to|from)\s*[:|-]?\s*)([^|.;\n{}]{2,48})(?=\s*(?:\||\.|;|\{DATE\}|\{TIME\}|\{CUR\}|\{NUM\}|$))/gi,
    "$1{TEXT}",
  );
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Group unparsed SMS messages by `(sender_norm, structural skeleton)` sorted by
 * cluster size descending, retaining up to `maxSamples` representative bodies.
 */
export function clusterUnparsedSms<T extends UnparsedSmsLike>(
  items: ReadonlyArray<T>,
  maxSamples = 2,
): UnparsedSmsCluster<T>[] {
  const byHash = new Map<string, UnparsedSmsCluster<T>>();

  for (const item of items) {
    const senderNorm = normalizeSender(item.sender) || "UNKNOWN";
    const skeleton = skeletonizeUnparsedBody(item.body);
    const clusterHash = sha256Hex(`${senderNorm}|${skeleton}`).slice(0, 24);
    const existing = byHash.get(clusterHash);
    if (existing) {
      existing.count++;
      existing.items.push(item);
      if (
        item.received_at &&
        (!existing.newest_received_at ||
          item.received_at > existing.newest_received_at)
      ) {
        existing.newest_received_at = item.received_at;
      }
      if (
        existing.sample_bodies.length < maxSamples &&
        !existing.sample_bodies.includes(item.body)
      ) {
        existing.sample_bodies.push(item.body);
      }
    } else {
      byHash.set(clusterHash, {
        cluster_hash: clusterHash,
        sender_norm: senderNorm,
        sender_display: item.sender || senderNorm,
        skeleton_preview: skeleton,
        count: 1,
        newest_received_at: item.received_at || "",
        sample_bodies: item.body ? [item.body] : [],
        items: [item],
      });
    }
  }

  return [...byHash.values()].sort(
    (a, b) =>
      b.count - a.count ||
      b.newest_received_at.localeCompare(a.newest_received_at),
  );
}
