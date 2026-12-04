import assert from "node:assert/strict";
import test from "node:test";
import {
  clusterUnparsedSms,
  skeletonizeUnparsedBody,
} from "../src/sms/cluster.ts";
import {
  decryptClusterPayload,
  encryptClusterPayload,
  generatePairingPassphrase,
  type EncryptedClusterPayload,
} from "../src/sms/e2eCrypto.ts";

test("clusterUnparsedSms collapses 90 repetitive unparsed SMSes into 3 distinct format clusters", () => {
  const items = [];
  // 50 messages of SAMPLE BANK format A
  for (let i = 0; i < 50; i++) {
    items.push({
      id: i + 1,
      sender: "SAMPLE BANK",
      received_at: `2026-11-${String((i % 25) + 1).padStart(2, "0")}T10:00:00Z`,
      sms_hash: `h-a-${i}`,
      body: `SAMPLE BANK Alert: Card *${String(1000 + i)} movement ${(10 + i * 1.5).toFixed(2)} AED | Ref: SAMPLE MERCHANT ${i} | 12-11-2026`,
    });
  }
  // 30 messages of DIB balance notice format B
  for (let i = 0; i < 30; i++) {
    items.push({
      id: 100 + i,
      sender: "DIB",
      received_at: `2026-11-${String((i % 20) + 1).padStart(2, "0")}T12:00:00Z`,
      sms_hash: `h-b-${i}`,
      body: `Your DIB A/C No. 0XX-XXXXXXX-01 Available Balance as of 11-NOV-2026 is AED ${(5000 + i * 100).toFixed(2)}.`,
    });
  }
  // 10 messages of ENBD e-statement notice format C
  for (let i = 0; i < 10; i++) {
    items.push({
      id: 200 + i,
      sender: "ENBD",
      received_at: `2026-11-${String((i % 10) + 1).padStart(2, "0")}T08:00:00Z`,
      sms_hash: `h-c-${i}`,
      body: `Dear Customer, your ENBD e-statement dated 01/11/2026 is now available in the mobile app.`,
    });
  }

  const clusters = clusterUnparsedSms(items, 2);
  assert.equal(clusters.length, 3, `Expected 3 clusters, got ${clusters.length}`);
  assert.equal(clusters[0].sender_norm, "SAMPLE BANK");
  assert.equal(clusters[0].count, 50);
  assert.equal(clusters[0].sample_bodies.length, 2);
  assert.equal(clusters[1].sender_norm, "DIB");
  assert.equal(clusters[1].count, 30);
  assert.equal(clusters[2].sender_norm, "ENBD");
  assert.equal(clusters[2].count, 10);

  const sk = skeletonizeUnparsedBody(items[0].body);
  assert.ok(!sk.includes("1000"), "card digits must be replaced in skeleton");
  assert.ok(!sk.includes("12-11-2026"), "date must be replaced in skeleton");
});

test("E2E cluster crypto (AES-256-GCM + PBKDF2): round-trips, hides plaintext, and rejects wrong passphrase", async () => {
  const pass = generatePairingPassphrase();
  assert.match(pass, /^[a-z]+-[a-z]+-[a-z]+-[a-z]+$/);

  const payload: EncryptedClusterPayload = {
    v: 1,
    sender: "SAMPLE BANK",
    sender_norm: "SAMPLE BANK",
    cluster_hash: "abc123cluster",
    count: 12,
    newest_received_at: "2026-11-12T08:40:00Z",
    sample_bodies: [
      "SAMPLE BANK Alert: Card *0000 movement 74.50 AED | Ref: SAMPLE PRIVATE ROASTERY | 12-11-2026",
    ],
  };

  const env = await encryptClusterPayload(payload, pass);
  const serializedEnv = JSON.stringify(env);

  // Zero plaintext leakage in uploaded envelope
  for (const secret of ["SAMPLE PRIVATE ROASTERY", "74.50", "movement", "0000"]) {
    assert.ok(
      !serializedEnv.includes(secret),
      `Ciphertext envelope leaked plaintext "${secret}"`,
    );
  }

  // Round-trip decryption with normalized passphrase formatting (spaces / caps)
  const humanTyped = pass.replace(/-/g, " ").toUpperCase();
  const decrypted = await decryptClusterPayload(env, humanTyped);
  assert.deepEqual(decrypted, payload);

  // Wrong passphrase MUST fail GCM authentication
  await assert.rejects(
    () => decryptClusterPayload(env, "wrong-pairing-pass-word"),
    /Incorrect pairing passphrase/i,
  );

  // Tampered ciphertext MUST fail GCM authentication
  const tampered = {
    ...env,
    ciphertext_b64:
      (env.ciphertext_b64[0] === "A" ? "B" : "A") + env.ciphertext_b64.slice(1),
  };
  await assert.rejects(
    () => decryptClusterPayload(tampered, pass),
    /Incorrect pairing passphrase/i,
  );
});

test("encrypted samples retain their own staging receipts and older samples remain preview-only", async () => {
  const {encryptedSampleReceipts, encryptedTeachSamples} = await import("../src/sms/e2eCrypto.ts");
  const items = ["A", "B", "C"].map((body,i)=>({body,sms_hash:"hash"+i,received_at:"2026-11-0"+(i+1)}));
  const payload: EncryptedClusterPayload = {v:1,sender:"DIB",sender_norm:"DIB",cluster_hash:"fixture",count:3,newest_received_at:"2026-11-03",sample_bodies:["B","A"]};
  assert.ok(encryptedTeachSamples(payload).every(sample=>sample.previewOnly));
  payload.sample_receipts = encryptedSampleReceipts(payload.sample_bodies,items);
  const samples = encryptedTeachSamples(payload);
  assert.deepEqual(samples.map(s=>[s.body,s.sms_hash,s.received_at,s.previewOnly]),[["B","hash1","2026-11-02",false],["A","hash0","2026-11-01",false]]);
});
