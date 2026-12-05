import { expect, test } from "@playwright/test";
import { createDefaultSmsLink } from "../src/mobile/smsLinks";
import { buildLearnedTemplateFromSpans } from "../src/sms/learned";
import { computeSmsHash } from "../src/mobile/smsPipeline";

for (const width of [320, 390]) {
  test(`review 120 DIB messages and rescan at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    const messages = Array.from({ length: 116 }, (_, i) => ({
      id: String(i),
      sender: "DIB",
      timestampMs: Date.UTC(2026, 10, 1) + i * 60000,
      body: `DIB Debit Card XX1234 was used for AED ${i + 1}.50 at SAMPLE CAFE. Ref OTP-5555.`,
    }));
    messages.push(
      { ...messages[1], id: "copy" },
      {
        ...messages[0],
        id: "otp",
        body: "Use OTP 123456 to authorize a payment of AED 55.",
      },
      {
        ...messages[0],
        id: "unknown",
        body: "Your account was debited. Reference unavailable.",
      },
      {
        ...messages[0],
        id: "balance",
        body: "Your available balance is AED 890.",
      },
    );
    const link = {
      ...createDefaultSmsLink("current", ["DIB"], "DIB"),
      id: "synthetic-link",
    };
    await page.addInitScript(
      (link) =>
        localStorage.setItem(
          "fuloos.mobile.smsLinks.v1:demo",
          JSON.stringify([link]),
        ),
      link,
    );
    // Replace only the device reads, leaving the React modal, scan, import and ledger intact.
    await page.route("**/src/mobile/platformBridge.ts*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body:
          (await response.text()) +
          `\nplatformBridge.readHistoricalSms = async () => ({ messages: ${JSON.stringify(messages)}, hasMore: false });
        platformBridge.getHandledSmsHashes = async () => [${JSON.stringify(computeSmsHash(messages[0]))}];`,
      });
    });
    await page.goto("http://127.0.0.1:4184/");
    await page.getByRole("button", { name: /explore the demo/i }).click();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: /SMS Auto-Capture/ }).click();
    await page.getByRole("button", { name: "Backfill", exact: true }).click();
    const select = page.getByRole("button", { name: /Send 115 to Triage Inbox/ });
    await expect(select).toBeVisible();
    await expect(page.getByText("Duplicates", { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText(/1 needs amount or format review/).first(),
    ).toBeVisible();
    await expect(
      page.getByText("4 duplicates and other excluded messages", { exact: true }),
    ).toBeVisible();
    const box = await select.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Import now", exact: true }).click();
    await expect(
      page.getByText(/Imported 115 transactions.*5 messages excluded/),
    ).toBeVisible();
    await page.getByRole("button", { name: "Backfill", exact: true }).click();
    await page.getByText(/duplicates and other excluded messages/).click();
    await expect(page.getByText("117 duplicates", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Select .* ready/ }),
    ).toHaveCount(0);
  });
}

test("Android shell reviews a saved format without advancing the history watermark", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const link = {
    ...createDefaultSmsLink("current", ["DIB"], "DIB"),
    id: "saved-format",
  };
  await page.addInitScript(
    (link) =>
      localStorage.setItem(
        "fuloos.mobile.smsLinks.v1:demo",
        JSON.stringify([link]),
      ),
    link,
  );
  await page.route("**/src/mobile/platformBridge.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        `\nplatformBridge.getUnparsedSms = async () => [1, 2].map(id => ({ id, sender: "DIB",
        body: "DIB Debit Card XX1234 was used for AED " + id + ".50 at SAMPLE CAFE.",
        received_at: "2026-11-01T00:00:00Z", sms_hash: "sample" + id }));
        platformBridge.readHistoricalSms = async () => { throw Error("Unexpected history scan"); };`,
    });
  });
  await page.goto("http://127.0.0.1:4184/?apk=1");
  await page.getByRole("button", { name: /explore the demo/i }).click();
  await page
    .locator(".m-dock-pill")
    .getByRole("button", { name: /More/ })
    .click();
  await page.getByRole("button", { name: /Unparsed SMS/ }).click();
  await page
    .getByRole("button", { name: /Review for Everyday account/ })
    .click();
  await page.getByRole("button", { name: /Select 2 ready/ }).click();
  await page.getByRole("button", { name: /Send 2 to Triage Inbox/ }).click();
  await expect(
    page.getByText(/Sent 2 transactions to your Triage Inbox/),
  ).toBeVisible();
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("fuloos.mobile.smsLinks.v1:demo")!),
  );
  expect(stored[0].last_synced_at).toBe(0);
});

test("teach a skipped group at 320px and retry a local dismissal after staging", async ({ page }) => {
  await page.setViewportSize({width: 320, height: 740});
  const link = {...createDefaultSmsLink("usd_travel", ["DIB"], "DIB"), id: "teach-link"};
  const bodies = [
    "Dear Juniper Vale, card movement 41.23 | Ref: Ember Shop | 2026-11-14 | Bal 8200.34",
    "Dear Aster, card movement 27.58 | Ref: Onyx Bakery | 2026-11-16 | Bal 7950.22",
    "Dear Rowan, card movement 19.45 | Ref: Fir Shop | 2026-11-17 | Bal 7800.22",
  ];
  const messages = bodies.map((body, i) => ({body, sender: "DIB", id: String(i), timestampMs: Date.UTC(2026,10,18,i)}));
  messages.push({...messages[0], id:"ready", body:"DIB Debit Card XX1234 was used for AED 12.50 at SAMPLE CAFE. Ref OTP-5555."});
  const local = messages.slice(0,3).map((m,i) => ({...m, id:i+10, sms_hash: computeSmsHash(m), received_at: new Date(m.timestampMs).toISOString()}));
  await page.addInitScript(link => localStorage.setItem("fuloos.mobile.smsLinks.v1:demo",JSON.stringify([link])), link);
  await page.route("**/src/mobile/platformBridge.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + `
      let local = ${JSON.stringify(local)}, attempts = 0;
      platformBridge.getUnparsedSms = async owner => owner === "demo" ? local : [];
      platformBridge.dismissUnparsedSms = async (id, owner) => {
        if (owner !== "demo" || ++attempts === 2) return false;
        local = local.filter(row => row.id !== id); return true;
      };
      platformBridge.readHistoricalSms = async () => ({messages:${JSON.stringify(messages)}, hasMore:false});
    `});
  });
  await page.goto("http://127.0.0.1:4184/");
  await page.getByRole("button", {name:/explore the demo/i}).click();
  await page.getByRole("button", {name:"More", exact:true}).click();
  await page.getByRole("button", {name:/SMS Auto-Capture/}).click();
  await page.getByRole("button", {name:"Backfill", exact:true}).click();
  await expect(page.getByRole("button", {name:/Send 1 to Triage Inbox/})).toBeEnabled();
  const teach = page.getByRole("button", {name:"Teach Qadr",exact:true});
  await teach.click();
  const dialog = page.getByRole("dialog", {name:"Teach this message format"});
  await dialog.getByRole("button", {name:"Cancel",exact:true}).click();
  await expect(page.getByRole("button", {name:/Send 1 to Triage Inbox/})).toBeEnabled();
  await teach.click();
  const button = (name: string | RegExp) => dialog.getByRole("button",{name,exact:typeof name === "string"});
  await button(/^Amount/).click();
  await button(/^19\.45/).click();
  await button(/^Balance/).click();
  await button("7800.22").click();
  await expect(dialog.getByText("3 of 3 messages match")).toBeVisible();
  const previews = dialog.getByRole("region",{name:"Extracted examples"});
  await expect(previews).toContainText("Onyx Bakery");
  await expect(previews).toContainText("7,950.22");
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button("Save format").click();
  await expect(dialog.getByRole("alert")).toContainText("Retry");
  await button("Save format").click();
  await expect(dialog).toHaveCount(0);
  const state = await page.evaluate(async () => {
    const {platformBridge} = await import("/src/mobile/platformBridge.ts");
    return {templates: await platformBridge.getLearnedTemplates("demo"), other: await platformBridge.getLearnedTemplates("other"), items:await platformBridge.getUnparsedSms("demo")};
  });
  expect(state.templates[0].hits).toBe(3);
  expect(JSON.stringify(state.templates)).not.toMatch(/Juniper|Ember|Aster|Onyx/);
  expect(state.other).toEqual([]);
  expect(state.items).toEqual([]);
});

test("signed-in teaching keeps the private matcher on device through reload", async ({page}) => {
  const writes: Array<{path:string; data:unknown}> = [];
  let reads = 0;
  let downloadLegacy = false;
  const legacyBody = "Card movement 42.75";
  const legacy = buildLearnedTemplateFromSpans({sender:"LEGACY", body:legacyBody,
    amountSpan:{start:14,end:19}, direction:"debit",txnType:"purchase"});
  await page.route("**/fixture-api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "POST") writes.push({path, data:route.request().postDataJSON()});
    else if (path.endsWith("/templates")) {
      reads++;
      await route.fulfill({json:{templates:downloadLegacy ? [legacy] : [],supported:true}});
      return;
    }
    await route.fulfill({json:{}});
  });
  await page.route("**/src/client.ts*", async route => {
    const response = await route.fetch();
    const source = (await response.text()).replace(/export const backend = [\s\S]*?;\n/, `
      export const backend = {
        kind:"supabase", url:"https://synthetic.invalid",
        getSession:async()=>({token:"synthetic", user:{id:"fixture-owner", email:"owner@example.test", verified:true}}),
        subscribe:()=>()=>{}, probeCollection:async()=>true, list:async()=>[],
        load:async()=>(await import("/src/demo.ts")).demoLedger(),
        loadCapturedAlerts:async()=>({alerts:[],supported:true}),
        loadLearnedTemplates:async()=>(await fetch("/fixture-api/templates")).json(),
        upsertLearnedTemplate:async t=>fetch("/fixture-api/templates",{method:"POST",body:JSON.stringify(t)}),
        createCapturedAlertsMany:async rows=>{await fetch("/fixture-api/alerts",{method:"POST",body:JSON.stringify(rows)});return rows.map(r=>({...r,id:"fixture-alert"}))},
        hasCapturedAlertHash:async()=>true
      };\n`);
    await route.fulfill({response,body:source});
  });
  const body = "Card movement 27.58 USD | Ref: Onyx Bakery | 2026-11-16 | Customer Sable Quill, sable@example.test";
  await page.route("**/src/mobile/platformBridge.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({response,body:await response.text()+`
      platformBridge.getLinks = async owner => owner === "https://synthetic.invalid|fixture-owner"
        ? [${JSON.stringify({...createDefaultSmsLink("usd_travel",["LEGACY"],""), id:"legacy-link"})}] : [];
      platformBridge.getUnparsedSms = async owner => owner !== "https://synthetic.invalid|fixture-owner" ? [] : [
        {id:7,sender:"DIB",body:${JSON.stringify(body)},sms_hash:"fixture-hash",received_at:"2026-11-16T12:00:00Z"},
        ...(location.search.includes("legacy") ? [{id:8,sender:"LEGACY",body:"Card movement 42.75",sms_hash:"legacy-hash",received_at:"2026-11-17T12:00:00Z"}] : [])
      ];
    `});
  });
  await page.setViewportSize({width:320,height:740});
  await page.goto("http://127.0.0.1:4184/?apk=1");
  await page.locator(".m-dock-pill").getByRole("button",{name:/More/}).click();
  await page.getByRole("button",{name:/Unparsed SMS/}).click();
  await page.getByRole("button",{name:"Teach Qadr",exact:true}).click();
  const dialog = page.getByRole("dialog",{name:"Teach this message format"});
  await expect(dialog.getByRole("region",{name:"Extracted examples"})).toContainText("Onyx Bakery");
  await dialog.getByRole("button",{name:"Save format"}).click();
  await expect(dialog).toHaveCount(0);
  const beforeReload = reads;
  await page.reload();
  await expect.poll(()=>reads).toBeGreaterThan(beforeReload);
  const local = await page.evaluate(async()=>{
    const {platformBridge} = await import("/src/mobile/platformBridge.ts");
    return platformBridge.getLearnedTemplates("https://synthetic.invalid|fixture-owner");
  });
  expect(local).toHaveLength(1);
  expect(writes.map(w=>w.path)).toEqual(["/fixture-api/alerts"]);
  expect(JSON.stringify(writes)).not.toMatch(/Sable|Quill|example\.test|skeleton|field_map/i);
  downloadLegacy = true;
  await page.goto("http://127.0.0.1:4184/?apk=1&legacy=1");
  await expect.poll(()=>writes.length).toBe(2);
  expect(writes[1]).toMatchObject({path:"/fixture-api/alerts",data:[{
    sms_hash:"legacy-hash",account_id:"usd_travel",parsed_amount:4275,parsed_currency:"USD",raw_text:"",
  }]});
  await expect.poll(()=>page.evaluate(async()=>{
    const {platformBridge} = await import("/src/mobile/platformBridge.ts");
    return (await platformBridge.getLearnedTemplates("https://synthetic.invalid|fixture-owner")).length;
  })).toBe(2);
  await page.reload();
  await page.locator(".m-dock-pill").getByRole("button",{name:/More/}).waitFor();
  expect(writes.map(w=>w.path)).toEqual(["/fixture-api/alerts","/fixture-api/alerts"]);
});
