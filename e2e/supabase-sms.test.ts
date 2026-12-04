import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { SupabaseBackend } from "../src/supabaseBackend.ts";
import { buildLearnedTemplateFromSpans } from "../src/sms/learned.ts";
import { smsRecordId } from "../src/sms/hash.ts";

test("Supabase backfill recovers a partial batch without local receipts or overwriting a saved row", async () => {
  const key = process.env.FULOOS_LOCAL_ANON_KEY;
  assert.ok(key, "Set FULOOS_LOCAL_ANON_KEY from the disposable local stack");
  const api = new SupabaseBackend("http://127.0.0.1:54321", key, undefined, undefined,
    { autoRefreshToken: false, detectSessionInUrl: false });
  const auth = await api.signUp(`sms-${randomUUID()}@example.test`, randomUUID());
  assert.ok(auth.session);
  const account = randomUUID();
  const rows = Array.from({ length: 120 }, (_, i) => ({
    id: smsRecordId(account, `synthetic-dib-${i}`, api.kind), account_id: account,
    type: "expense" as const, date: "2026-01-02", amount: i + 1,
    category_id: null, to_account_id: null, payee: "Sample cafe", notes: "",
  }));
  const bad = rows.map((row, i) => i === 101 ? { ...row, amount: 0 } : row);
  const partial: number[] = [];
  await assert.rejects(api.createMany("transactions", bad, n => partial.push(n), undefined, true));
  assert.deepEqual(partial, [100]);
  await api.save("transactions", { payee: "Edited after save" }, rows[0].id);
  // Seed one row of the second chunk too, as happens with an overlapping scan.
  await api.createMany("transactions", [rows[105]], () => {}, undefined, true);
  for (let attempt = 0; attempt < 2; attempt++) {
    const ids = new Set<string>();
    await api.createMany("transactions", rows, (_, saved) => {
      for (const record of saved) {
        ids.add(record.id);
        if (record.id === rows[0].id) assert.equal(record.payee, "Edited after save");
        assert.ok(record.amount > 0);
      }
    }, undefined, true);
    assert.equal(ids.size, 120);
  }
  api.signOut();
});

test("taught alerts confirm owner-visible hashes and recover a partial write", async () => {
  const key = process.env.FULOOS_LOCAL_ANON_KEY!;
  const signIn = async () => {
    const api = new SupabaseBackend("http://127.0.0.1:54321", key, undefined, undefined,
      { autoRefreshToken: false, detectSessionInUrl: false });
    assert.ok((await api.signUp(`teach-${randomUUID()}@example.test`, randomUUID())).session);
    return api;
  };
  const owner = await signIn();
  const other = await signIn();
  const draft = { account_id: randomUUID(), raw_text: "", parsed_currency: "USD", parsed_amount: 2758,
    status: "pending" as const, source: "sms_native" as const, parsed_type: "expense" as const,
    subject: "DIB SMS", parsed_date: "2026-11-16", parsed_payee: "Onyx Bakery", parsed_notes: "",
    account_hint: "", created_at_iso: "2026-11-16T12:00:00Z", sms_hash: "teach-synthetic-a" };
  assert.equal((await owner.createCapturedAlertsMany([draft])).length, 1);
  await assert.rejects(owner.createCapturedAlertsMany([{...draft, sms_hash: "teach-synthetic-b", parsed_amount: -1}]));
  assert.equal(await owner.hasCapturedAlertHash("teach-synthetic-b"), false);
  assert.equal(await other.hasCapturedAlertHash(draft.sms_hash), false);
  assert.equal((await owner.createCapturedAlertsMany([draft])).length, 0);
  assert.equal(await owner.hasCapturedAlertHash(draft.sms_hash), true);
  const second = {...draft, sms_hash: "teach-synthetic-b"};
  await owner.createCapturedAlertsMany([second]);
  const rows = (await owner.loadCapturedAlerts()).alerts;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.account_id === draft.account_id && row.raw_text === "" && row.parsed_currency === "USD"));
  const body = "Dear Juniper Vale, card movement 27.58";
  const start = body.indexOf("27.58");
  const template = buildLearnedTemplateFromSpans({body, sender:"DIB", amountSpan:{start,end:start+5}, direction:"debit", txnType:"purchase"});
  // Seed an existing remote record directly in the disposable fixture. The app only reads it.
  const auth = await owner.signUp(`legacy-${randomUUID()}@example.test`, randomUUID());
  assert.ok(auth.session);
  const seed = await fetch("http://127.0.0.1:54321/rest/v1/fuloos_learned_templates", {
    method: "POST", headers: {apikey: key, Authorization: `Bearer ${auth.session.token}`, "Content-Type": "application/json"},
    body: JSON.stringify({...template, user_id: auth.session.user.id}),
  });
  assert.equal(seed.status, 201);
  assert.equal((await other.loadLearnedTemplates()).templates.length, 0);
  const saved = (await owner.loadLearnedTemplates()).templates;
  assert.equal(saved[0].id, template.id);
  assert.doesNotMatch(JSON.stringify(saved), /Juniper|Vale|27\.58/);
  owner.signOut();
  other.signOut();
});
