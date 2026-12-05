import { expect, test } from "@playwright/test";
import { createDefaultSmsLink } from "../src/mobile/smsLinks";

for (const width of [320, 390]) {
  test(`native Bank Links actions and a private 373-message backfill at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 745 });
    const link = { ...createDefaultSmsLink("current", ["DIB"], "DIB"), id: "fixture-dib-link" };
    const otherLink = { ...createDefaultSmsLink("usd_travel", ["DIB"], "DIB", "9182"), id: "fixture-other-card" };
    await page.addInitScript(links => localStorage.setItem("fuloos.mobile.smsLinks.v1:demo", JSON.stringify(links)), [link, otherLink]);

    const messages = Array.from({ length: 372 }, (_, i) => {
      const amount = `AED ${i + 1}.34`;
      const balance = "Available balance is AED 450.00.";
      let body = "";
      if (i < 43) body = `${i % 2 ? "Online" : "POS"} Purchase of ${amount} from a/c no. XX0000 on 04-DEC-2026 from Sample Shop. ${balance}`;
      else if (i < 137) body = `${amount} has been drawn from A/C No. XX0000 as ${["outgoing fund transfer", "service fee", "unidentified debit"][i % 3]}. ${balance}`;
      else if (i % 4 === 0) body = `Your verification code for a purchase of ${amount} is 839227.`;
      else if (i % 4 === 1) body = `POS Purchase of ${amount} declined. ${balance}`;
      else if (i % 4 === 2) body = `Exclusive offer: get 10% off your next purchase of ${amount}.`;
      else body = `Your available balance is ${amount}.`;
      if (i === 371) body = "DIB Debit Card XX9182 was used for AED 19.00 at Sample Abroad. Reference OTP 5555.";
      if (i === 1 || i === 45) body += " Reference OTP 5555.";
      return { body, sender: "DIB", id: String(i), timestampMs: Date.UTC(2026, 11, 4) + 60000 * i };
    });
    messages.push({ ...messages[0], id: "duplicate" });
    await page.route("**/src/mobile/platformBridge.ts*", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()) + `
        platformBridge.readHistoricalSms = async () => ({messages: ${JSON.stringify(messages)}, hasMore: false});` });
    });
    await page.goto("http://127.0.0.1:4184/?apk=1");
    await page.getByRole("button", { name: /explore the demo/i }).click();
    await page.locator(".m-dock-pill").getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: /SMS Inbox & Auto-Capture/ }).click();
    await page.getByRole("tab", { name: "Bank Links" }).click();
    const account = page.getByRole("region", { name: "Everyday account" });
    await account.getByRole("button", { name: "Pause" }).click();
    await expect(account.getByText("Paused", { exact: true })).toBeVisible();
    await account.getByRole("button", { name: "Resume" }).click();
    await account.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("heading", { name: "Edit SMS Account Link" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(account).toBeVisible();
    await page.getByRole("button", { name: "Link bank sender" }).click();
    await expect(page.getByRole("heading", { name: "Link Account to SMS Sender" })).toBeVisible();
    await page.keyboard.press("Escape");

    await account.getByRole("button", { name: "Backfill" }).click();
    await expect(page.getByRole("heading", { name: "Scan Historical SMS" })).toBeVisible();
    await expect(page.locator(".sms-stat-tile").filter({ hasText: "Scanned" }).locator("strong")).toHaveText("373");
    await expect(page.locator(".sms-stat-tile").filter({ hasText: "Check formats" }).locator("strong")).toHaveText("94");
    await expect(page.locator(".sms-stat-tile").filter({ hasText: "Duplicates" }).locator("strong")).toHaveText("1");
    await expect(page.getByText("Transfer details to verify", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Fee details to verify", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Teach Qadr" }).first()).toBeVisible();
    await page.getByText("236 duplicates and other excluded messages", { exact: true }).click();
    await expect(page.getByText(/one-time|OTPs/i).first()).toBeVisible();
    await expect(page.getByText(/other cards on same sender/i)).toBeVisible();
    await expect(page.getByText("839227", { exact: false })).toHaveCount(0);
    await expect(page.getByText("5555", { exact: false })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send 43 to Triage Inbox" })).toBeVisible();
    await page.getByRole("button", { name: "Send 43 to Triage Inbox" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Sent 43 transactions/ })).toBeVisible();
    let stored = await page.evaluate(() => JSON.parse(localStorage.getItem("fuloos.mobile.smsLinks.v1:demo")!));
    expect(stored[0].last_synced_at).toBe(0);
    await page.getByRole("button", { name: "Back to Bank Links" }).click();
    await account.getByRole("button", { name: "Backfill" }).click();
    await expect(page.locator(".sms-stat-tile").filter({ hasText: "Duplicates" }).locator("strong")).toHaveText("44");
    await expect(page.getByRole("button", { name: "Send 0 to Triage Inbox" })).toBeDisabled();
    await page.keyboard.press("Escape");

    await account.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(account.getByText(/transactions and inbox drafts are kept/)).toBeVisible();
    await account.getByRole("button", { name: "Cancel" }).click();
    await expect(account).toBeVisible();
    await account.getByRole("button", { name: "Remove", exact: true }).click();
    await account.getByRole("button", { name: "Remove link" }).click();
    await expect(account).toHaveCount(0);
    stored = await page.evaluate(() => JSON.parse(localStorage.getItem("fuloos.mobile.smsLinks.v1:demo")!));
    expect(stored.map((item: { id: string }) => item.id)).toEqual([otherLink.id]);
  });
}

for (const width of [320, 390]) {
  test(`review an individual skipped OTP and unskip a category without staging real OTPs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 745 });
    const link = { ...createDefaultSmsLink("current", ["ADCB"], "ADCB"), id: "manual-otp-review" };
    await page.addInitScript(link => localStorage.setItem("fuloos.mobile.smsLinks.v1:demo", JSON.stringify([link])), link);
    const rows = [
      "AED 31.20 spent on your ADCB Card XX8273 at Sample Orchard CAFE on 04/12/2026. Ref OTP-7224. Avl Bal is AED 400.",
      "Use OTP 839227 to authorize a payment of AED 20.",
      "Card movement 18.52 | Ref: Sample Bookshop | 2026-12-04 | Available balance is AED 401.00.",
      "Your available balance is AED 880.00.",
    ].map((body,i) => ({ body, sender: "ADCB", id: String(i), timestampMs: Date.UTC(2026, 11, 4) + i * 60000 }));
    rows.push({ ...rows[0], id: "exact-copy" });
    await page.route("**/src/mobile/platformBridge.ts*", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `
        platformBridge.readHistoricalSms = async () => ({messages: ${JSON.stringify(rows)}, hasMore: false});` });
    });
    await page.goto("http://127.0.0.1:4184/?apk=1");
    await page.getByRole("button", { name: /explore the demo/i }).click();
    await page.locator(".m-dock-pill").getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: /SMS Inbox & Auto-Capture/ }).click();
    await page.getByRole("tab", { name: "Bank Links" }).click();
    await page.getByRole("button", { name: "Backfill" }).click();
    await expect(page.getByRole("button", { name: "Send 0 to Triage Inbox" })).toBeDisabled();
    await page.getByText(/duplicates and other excluded messages/).click();
    const otp = page.locator(".sms-skip-category").filter({ hasText: /2 OTPs/ });
    await expect(otp.getByText(/Sample Orchard/)).toHaveCount(0);
    await otp.locator("summary").click();
    const readyRow = otp.locator(".sms-format-sample").filter({ hasText: /Sample Orchard/i });
    await readyRow.getByRole("checkbox").check();
    const bulk = otp.getByRole("checkbox", { name: "Unskip category for review" });
    await expect(bulk).toHaveJSProperty("indeterminate", true);
    await expect(readyRow.getByRole("status")).toContainText("Added to Check transaction formats");
    await expect(page.getByRole("button", { name: "Send 0 to Triage Inbox" })).toBeDisabled();
    await bulk.check();
    await expect(otp.getByRole("status").filter({ hasText: /Still excluded/ })).toHaveCount(1);
    await expect(otp.getByText(/839227|7224/)).toHaveCount(0);
    await page.getByRole("button", { name: /Select 1 ready/ }).click();
    await expect(page.getByRole("button", { name: "Send 1 to Triage Inbox" })).toBeEnabled();
    await bulk.uncheck();
    await expect(page.getByRole("button", { name: "Send 0 to Triage Inbox" })).toBeDisabled();
    await bulk.check();
    await page.getByRole("button", { name: /Select 1 ready/ }).click();

    const notices = page.locator(".sms-skip-category").filter({ hasText: /2 balance notices/i });
    await notices.locator("summary").click();
    await notices.getByRole("checkbox", { name: "Unskip category for review" }).check();
    await expect(notices.getByRole("status").filter({ hasText: /Still excluded/ })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Teach Qadr" })).toBeVisible();
    await page.getByRole("button", { name: "Teach Qadr" }).click();
    await expect(page.getByRole("dialog", { name: "Teach this message format" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();

    const duplicates = page.locator(".sms-skip-category").filter({ hasText: /1 duplicates/i });
    await duplicates.locator("summary").click();
    await duplicates.getByRole("checkbox", { name: "Unskip category for review" }).check();
    await expect(duplicates.getByRole("status")).toContainText("matches an existing record");
    await page.getByRole("button", { name: "Send 1 to Triage Inbox" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Sent 1 transactions/ })).toBeVisible();
    await page.getByRole("button", { name: "Back to Bank Links" }).click();
    await page.getByRole("button", { name: "Backfill" }).click();
    await expect(page.getByRole("button", { name: "Send 0 to Triage Inbox" })).toBeDisabled();
  });
}
