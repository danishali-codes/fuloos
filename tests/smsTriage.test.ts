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

import {
  alertToImportTransaction,
  isLikelyTransferAlert,
  suggestTransferAccountsForAlert,
} from "../src/captureAlerts.ts";
import { balance, totals } from "../src/domain.ts";
import {
  groupBackfillForReview,
  prepareEngineState,
  rescueSkippedSms,
  canImportSms,
} from "../src/mobile/smsPipeline.ts";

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

test("groupBackfillForReview produces categorised skip buckets and rescueSkippedSms recovers false-positive OTPs", () => {
  const ledger = demoLedger();
  const acc = ledger.accounts[0]!;
  const link = {
    id: "l-adcb",
    created_at: "2026-11-01T00:00:00Z",
    ...createDefaultSmsLink(acc.id, ["ADCB"], "ADCB"),
  };
  const ctx: SmsEngineContext = {
    links: [link],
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

  const validPurchase = {
    id: "s1",
    sender: "ADCB",
    body: "AED 48.50 spent on your ADCB Card XX4512 at TALABAT, DUBAI-AE on 07/11/2026. Avl Bal is AED 4,210.50.",
    timestampMs: Date.UTC(2026, 10, 7, 10, 0, 0),
  };
  const dupPurchase = { ...validPurchase, id: "s1-dup" };
  const trueOtp = {
    id: "s2",
    sender: "ADCB",
    body: "Your OTP for ADCB online payment is 482910. Do not share it with anyone.",
    timestampMs: Date.UTC(2026, 10, 8, 10, 0, 0),
  };
  const falsePositiveOtp = {
    id: "s3",
    sender: "ADCB",
    body: "AED 85.00 spent on your ADCB Card XX4512 at SAMPLE REWARDS CAFE, DUBAI-AE on 12/11/2026. Ref OTP-9921. Avl Bal is AED 4,064.50.",
    timestampMs: Date.UTC(2026, 10, 12, 10, 0, 0),
  };
  const promoSms = {
    id: "s4",
    sender: "ADCB",
    body: "Exclusive offer! Enjoy 20% cashback on dining this weekend with your ADCB Card. Apply now at adcb.example/promo.",
    timestampMs: Date.UTC(2026, 10, 9, 10, 0, 0),
  };
  const declinedSms = {
    id: "s5",
    sender: "ADCB",
    body: "Your ADCB Card XX4512 transaction of AED 195.00 at SAMPLE ELECTRONICS was declined due to incorrect PIN.",
    timestampMs: Date.UTC(2026, 10, 10, 10, 0, 0),
  };
  const balanceSms = {
    id: "s6",
    sender: "ADCB",
    body: "Your ADCB Card XX4512 monthly summary is ready. Avl Bal is AED 4,064.50.",
    timestampMs: Date.UTC(2026, 10, 11, 10, 0, 0),
  };

  const prepared = prepareEngineState(ctx);
  const decisions = [
    validPurchase,
    dupPurchase,
    trueOtp,
    falsePositiveOtp,
    promoSms,
    declinedSms,
    balanceSms,
  ].map((m) => processSingleSms(m, ctx, prepared));

  const summary = groupBackfillForReview(decisions);
  assert.equal(summary.totalScanned, 7);
  assert.equal(summary.duplicateCount, 1);
  assert.equal(summary.skippedCount, 5);

  const byCat = new Map(summary.skippedBuckets.map((b) => [b.category, b]));
  assert.equal(byCat.get("otp")?.count, 2, "OTP bucket catches both true & false-positive OTP");
  assert.equal(byCat.get("promo")?.count, 1);
  assert.equal(byCat.get("declined")?.count, 1);
  assert.equal(byCat.get("duplicate")?.count, 1);
  assert.equal(byCat.get("balance_notice")?.count, 1);

  // User unchecks the false-positive OTP -> rescueSkippedSms bypasses OTP filter and extracts the real transaction
  const rescued = rescueSkippedSms(falsePositiveOtp, link, ctx);
  assert.equal(rescued.action, "needs_review");
  assert.ok(rescued.transaction, "rescued SMS produces a transaction");
  assert.equal(rescued.transaction.amount, 8500);
  assert.equal(rescued.transaction.date, "2026-11-12");
  assert.match(rescued.transaction.payee, /sample rewards cafe/i);

  // A real balance notice stays excluded.
  const rescuedStub = rescueSkippedSms(balanceSms, link, ctx);
  assert.equal(rescuedStub.skipCategory, "balance_notice");
  assert.equal(rescuedStub.transaction, undefined);
  for (const raw of [trueOtp, declinedSms, promoSms, balanceSms]) {
    assert.equal(canImportSms(rescueSkippedSms(raw, link, ctx)), false);
  }
  const state = prepareEngineState(ctx);
  assert.equal(canImportSms(rescueSkippedSms(falsePositiveOtp, link, ctx, state)), true);
  assert.equal(rescueSkippedSms(falsePositiveOtp, link, ctx, state).skipCategory, "duplicate");
  assert.equal(rescueSkippedSms(falsePositiveOtp, link, { ...ctx,
    processedSmsHashes: [rescued.smsHash] }).skipCategory, "duplicate");
});

test("credit card bill payment SMS can be labelled as a Transfer with smart From -> To defaults", () => {
  const ledger = demoLedger();
  const ccPaymentAlert = ledger.captured_alerts?.find(
    (a) => a.id === "demo-alert-7",
  );
  assert.ok(ccPaymentAlert, "demo ledger includes synthetic credit card bill payment alert");
  assert.equal(ccPaymentAlert.parsed_type, "income");
  assert.equal(isLikelyTransferAlert(ccPaymentAlert), true);

  // Smart default: credit received on the Credit Card -> From checking ("current") -> To credit card ("card")
  const suggested = suggestTransferAccountsForAlert(ccPaymentAlert, ledger);
  assert.equal(suggested.fromAccountId, "current");
  assert.equal(suggested.toAccountId, "card");

  // Group metadata flags likelyTransfer and keeps it out of blind high-confidence income approval
  const groups = groupStagedAlertsByMerchant(ledger.captured_alerts, ledger);
  const ccGroup = groups.find((g) => g.label === "Credit Card Payment Received");
  assert.ok(ccGroup);
  assert.equal(ccGroup.likelyTransfer, true);
  const highConf = findHighConfidenceStagedGroups(groups, 0.85);
  assert.ok(
    !highConf.some((g) => g.key === ccGroup.key),
    "likelyTransfer alerts are not auto-approved as income",
  );

  // Converting the staged group as Transfer creates a valid transfer transaction
  const txs = buildImportTransactionsForStagedGroup(ccGroup, ledger, {
    categoryId: null,
    typeOverride: "transfer",
    fromAccountId: suggested.fromAccountId,
    toAccountId: suggested.toAccountId,
  });
  assert.equal(txs.length, 1);
  assert.equal(txs[0].type, "transfer");
  assert.equal(txs[0].account_id, "current");
  assert.equal(txs[0].to_account_id, "card");
  assert.equal(txs[0].category_id, null);
  assert.equal(txs[0].amount, 250000);

  // Verify ledger accounting: transfers move money from current -> card WITHOUT inflating income!
  const beforeCurrent = balance(
    ledger.accounts.find((a) => a.id === "current")!,
    ledger.transactions,
  );
  const beforeCard = balance(
    ledger.accounts.find((a) => a.id === "card")!,
    ledger.transactions,
  );
  const beforeIncome = totals(ledger.transactions).income;

  const withTransfer = [
    ...ledger.transactions,
    { ...txs[0], id: "tx-cc-transfer" },
  ];
  assert.equal(
    balance(ledger.accounts.find((a) => a.id === "current")!, withTransfer),
    beforeCurrent - 250000,
  );
  assert.equal(
    balance(ledger.accounts.find((a) => a.id === "card")!, withTransfer),
    beforeCard + 250000,
  );
  assert.equal(totals(withTransfer).income, beforeIncome);

  // Outgoing checking-side card repayment alert also defaults From: current -> To: card
  const outgoingRepayment = {
    ...ccPaymentAlert,
    id: "out-cc-1",
    parsed_type: "expense" as const,
    account_id: "current",
    parsed_payee: "Credit Card Bill Payment",
  };
  const outPair = suggestTransferAccountsForAlert(outgoingRepayment, ledger);
  assert.equal(outPair.fromAccountId, "current");
  assert.equal(outPair.toAccountId, "card");
  const outTx = alertToImportTransaction(outgoingRepayment, ledger, {
    type: "transfer",
  });
  assert.equal(outTx.type, "transfer");
  assert.equal(outTx.account_id, "current");
  assert.equal(outTx.to_account_id, "card");
  assert.equal(outTx.category_id, null);
});
