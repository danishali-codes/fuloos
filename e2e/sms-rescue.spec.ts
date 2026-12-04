import { expect, test } from "@playwright/test";
import { createDefaultSmsLink } from "../src/mobile/smsLinks";
import { computeSmsHash } from "../src/mobile/smsPipeline";

for (const width of [320, 390]) {
  test(`review 120 skipped DIB messages and rescan at ${width}px`, async ({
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
    const select = page.getByRole("button", { name: /Select 115 ready/ });
    await expect(select).toBeVisible();
    await expect(page.getByText(/2 duplicate/).first()).toBeVisible();
    await expect(
      page.getByText(/1 needs amount or format review/).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/1 non-transaction alert/).first(),
    ).toBeVisible();
    const box = await select.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await select.click();
    await page.getByRole("button", { name: "Import now", exact: true }).click();
    await expect(
      page.getByText(/Imported 115 transactions.*5 messages excluded/),
    ).toBeVisible();
    await page.getByRole("button", { name: "Backfill", exact: true }).click();
    await expect(page.getByText(/117 duplicate/).first()).toBeVisible();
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
