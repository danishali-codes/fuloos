import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { SupabaseBackend } from "../src/supabaseBackend.ts";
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
