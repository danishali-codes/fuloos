import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { demoLedger } from "../src/demo.ts";
import { createDefaultSmsLink } from "../src/mobile/smsLinks.ts";
import {
  processSingleSms,
  type SmsEngineContext,
} from "../src/mobile/smsPipeline.ts";
import {
  buildAlertDraftsFromDecisions,
  buildImportTransactionsForStagedGroup,
  findHighConfidenceStagedGroups,
  groupStagedAlertsByMerchant,
  groupUncategorisedTransactionsByMerchant,
} from "../src/triageInbox.ts";

test("buildAlertDraftsFromDecisions strips raw SMS text, deduplicates sms_hash, and tags batch_id + merchant_key", () => {
  const ledger = demoLedger();
  const acc = ledger.accounts[0]!;
  const ctx: SmsEngineContext = {
    links: [
      {
        id: "l-adcb",
        created_at: "2026-11-01T00:00:00Z",
        ...createDefaultSmsLink(acc.id, ["ADCB"], "ADCB"),
      },
    ],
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
    rules: [],
    learningSettings: null,
    learningExamples: [],
    categoryMap: {},
    baseModel: null,
    existingKeys: [],
  };

  const sms1 = {
    id: "m1",
    sender: "ADCB",
    body: "Your Debit Card XXX1234 was used for AED 48.50 on 03/11/2026 10:21:05 at SAMPLE CAFE,DUBAI-AE. Avl.Bal is AED 1,500.00",
    timestampMs: Date.UTC(2026, 10, 3, 6, 21, 5),
  };
  const sms2SameMinuteDup = { ...sms1, id: "m1-dup" };
  const sms3DifferentMin = {
    id: "m2",
    sender: "ADCB",
    body: "Your Debit Card XXX1234 was used for AED 48.50 on 03/11/2026 10:25:05 at SAMPLE CAFE,DUBAI-AE. Avl.Bal is AED 1,451.50",
    timestampMs: Date.UTC(2026, 10, 3, 6, 25, 5),
  };
  const otpSms = {
    id: "m-otp",
    sender: "ADCB",
    body: "Your OTP for online payment is 482910. Do not share it.",
    timestampMs: Date.UTC(2026, 10, 3, 6, 30, 0),
  };

  const decisions = [sms1, sms2SameMinuteDup, sms3DifferentMin, otpSms].map(
    (m) => processSingleSms(m, ctx),
  );
  const drafts = buildAlertDraftsFromDecisions(decisions, "batch_test_1");

  assert.equal(drafts.length, 2, "OTP skipped and exact duplicate hash deduped");
  for (const d of drafts) {
    assert.equal(d.raw_text, "", "raw_text must always be empty for privacy");
    assert.equal(d.batch_id, "batch_test_1");
    assert.ok(d.sms_hash && d.sms_hash.length === 64);
    assert.ok(
      d.merchant_key && d.merchant_key.toLowerCase().includes("sample cafe"),
    );
  }
});

test("groupStagedAlertsByMerchant groups by merchant count desc, supports live re-scoring, and detects high-confidence groups", () => {
  const ledger = demoLedger();
  const groups = groupStagedAlertsByMerchant(ledger.captured_alerts, ledger);
  assert.ok(groups.length >= 3);
  // Talabat has 3 staged alerts -> must be first!
  assert.equal(groups[0].label, "Talabat");
  assert.equal(groups[0].count, 3);
  assert.equal(groups[0].totalMinor, 4850 + 6200 + 3900);

  // Sample Coffee Roasters has 2 staged alerts -> second!
  assert.equal(groups[1].label, "Sample Coffee Roasters");
  assert.equal(groups[1].count, 2);

  // High-confidence filter picks Talabat & Carrefour (>= 0.85), excludes uncategorised Sample Coffee Roasters
  const highConf = findHighConfidenceStagedGroups(groups, 0.85);
  assert.ok(highConf.some((g) => g.label === "Talabat"));
  assert.ok(!highConf.some((g) => g.label === "Sample Coffee Roasters"));

  // Live re-scoring boosts Sample Coffee Roasters when personal model learns it
  const rescored = groupStagedAlertsByMerchant(
    ledger.captured_alerts,
    ledger,
    (merchant) =>
      merchant?.toLowerCase().includes("sample coffee")
        ? {
            category_id: "food",
            confidence: 0.96,
            decidedBy: "personal",
            payee: "Sample Coffee Roasters",
          }
        : {
            category_id: null,
            confidence: 0,
            decidedBy: "none",
            payee: null,
          },
  );
  const coffee = rescored.find((g) => g.label === "Sample Coffee Roasters");
  assert.equal(coffee?.suggestedCategoryId, "food");
  assert.equal(coffee?.confidence, 0.96);

  // Uncategorised escape-hatch builds valid ImportTransactions with category_id: null
  const uncatTxs = buildImportTransactionsForStagedGroup(coffee!, ledger, {
    categoryId: null,
  });
  assert.equal(uncatTxs.length, 2);
  assert.equal(uncatTxs[0].category_id, null);
});

test("groupUncategorisedTransactionsByMerchant groups only non-transfer uncategorised ledger rows by count desc", () => {
  const ledger = demoLedger();
  const baseTx = ledger.transactions[0]!;
  const extraTxs = [
    { ...baseTx, id: "u1", type: "expense" as const, category_id: "", payee: "Sample Mart", amount: 5000 },
    { ...baseTx, id: "u2", type: "expense" as const, category_id: "", payee: "Sample Mart", amount: 7500 },
    { ...baseTx, id: "u3", type: "expense" as const, category_id: "", payee: "Sample Bakery", amount: 2200 },
    // Transfers have no category_id by design and must NEVER appear in Uncategorised triage
    { ...baseTx, id: "u-xfer", type: "transfer" as const, category_id: "", payee: "Own Savings", amount: 100000 },
  ];

  const groups = groupUncategorisedTransactionsByMerchant(extraTxs, ledger);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, "Sample Mart");
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].totalMinor, 12500);
  assert.equal(groups[1].label, "Sample Bakery");
  assert.equal(groups[1].count, 1);
});

test("20261201000000_sms_triage_and_e2e_sync.sql enforces sms_hash idempotency and owner-only RLS", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261201000000_sms_triage_and_e2e_sync.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(sql, /idx_fuloos_captured_alerts_user_sms_hash/i);
  assert.match(sql, /create table if not exists public\.fuloos_learned_templates/i);
  assert.match(sql, /create table if not exists public\.fuloos_encrypted_sms_clusters/i);
  assert.match(sql, /fuloos_learned_templates enable row level security/i);
  assert.match(sql, /fuloos_encrypted_sms_clusters enable row level security/i);
  assert.match(sql, /auth\.uid\(\)\s*=\s*user_id/i);
});

test("full backup export & parseAndValidateBackup accept sms_native staged alerts with triage/FX metadata", async () => {
  const { createBackup, parseAndValidateBackup, serializeBackup } =
    await import("../src/backup.ts");
  const ledger = demoLedger();
  const json = serializeBackup(createBackup(ledger, []));
  const parsed = parseAndValidateBackup(json);
  assert.equal(
    parsed.preview.counts.capturedAlerts,
    ledger.captured_alerts?.length ?? 0,
  );
});
