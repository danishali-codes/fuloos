import { test, expect } from "@playwright/test";

for (const apk of [false, true]) {
  for (const width of [320, 360, 390, 412]) {
    test(`${apk ? "Android shell" : "web"} account sheet at ${width}px`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width, height: 740 },
        hasTouch: true,
      });
      const page = await context.newPage();
      await page.goto(
        apk ? "http://127.0.0.1:4184/?apk=1" : "http://127.0.0.1:4173/",
      );
      await expect(async () => {
        const demo = page.getByRole("button", { name: /explore the demo/i });
        if (await demo.isVisible()) await demo.click();
        await expect(
          page.locator(apk ? ".m-dock-pill" : ".mobile-bottom-nav"),
        ).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 15_000 });
      const nav = page.locator(apk ? ".m-dock-pill" : ".mobile-bottom-nav");
      if (!apk) {
        const more = nav.getByRole("button", { name: "More" });
        await more.click();
        const sheet = page.getByRole("dialog", { name: "More workspace sections" });
        await expect(sheet.getByRole("button", { name: "Inbox", exact: true })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
      }
      const accounts = nav.getByRole("button", { name: "Accounts" });
      await expect.poll(async () => (await accounts.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
      await accounts.tap();
      await expect(accounts).toHaveAttribute("aria-current", "page");
      const trigger = page
        .locator(apk ? ".m-acc-matte" : ".phone-account-trigger")
        .first();
      await trigger.tap();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("button", { name: /edit account/i }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const box = await dialog.locator(".m-sheet").boundingBox();
          return box && Math.round(box.y + box.height);
        })
        .toBe(740);
      await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name: /view (transactions|activity)/i })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await trigger.tap();
      await dialog.getByRole("button", { name: /delete account/i }).tap();
      await expect(
        page.getByRole("button", { name: /cancel/i }).first(),
      ).toBeVisible();
      await context.close();
    });
  }
}
