import { expect, test } from "@playwright/test";

test("public landing keeps download and portal access distinct", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "See where your dirhams go." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download for Android" })).toHaveAttribute(
    "href", "https://github.com/danishali-codes/fuloos/releases/latest",
  );
  await page.getByRole("link", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/\?login=1$/);
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.getByRole("button", { name: /explore the demo/i }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("region", { name: "Review queue" }).getByRole("button").click();
  await expect(page.getByRole("heading", { name: "Inbox", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /sign in to save/i }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("existing callback and standalone entry still bypass the landing", async ({ page }) => {
  for (const path of ["/?settings=notifications", "/?code=fixture", "/#type=recovery"]) {
    await page.goto(path);
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.locator(".public-qadr")).toHaveCount(0);
  }
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/");
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("synthetic signed-in root opens the ledger without showing the public page", async ({ page }) => {
  await page.route("**/src/client.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/export const backend = [\s\S]*?;\n/, `
      export const backend = {
        kind: "supabase", url: "https://synthetic.invalid",
        getSession: async () => ({ token: "synthetic", user: { id: "fixture-owner", email: "owner@example.test", verified: true } }),
        subscribe: () => () => {}, probeCollection: async () => true, list: async () => [],
        load: async () => (await import("/src/demo.ts")).demoLedger(),
        loadCapturedAlerts: async () => ({ alerts: [], supported: true })
      };\n`);
    await route.fulfill({ response, body });
  });
  await page.goto("http://127.0.0.1:4184/");
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(page.locator(".public-qadr, .auth-form")).toHaveCount(0);
});

test("narrow Arabic dark phone web shows all destinations and no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() => {
    localStorage.setItem("fuloos.locale", "ar");
    localStorage.setItem("fuloos-theme", "dark");
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".public-qadr")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.locator(".public-qadr .text-button").click();
  const bottomNav = page.locator(".mobile-bottom-nav");
  await expect(bottomNav.getByRole("button")).toHaveCount(5);
  for (const label of [/^الرئيسية$/, /النشاط$/, /^الحسابات$/, /^التحليلات$/]) {
    await bottomNav.getByRole("button", { name: label }).click();
    const dimensions = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll(".web-workspace *")].map(el => ({ cls: el.getAttribute("class"), left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right })).filter(el => el.left < -2 || el.right > 322).slice(0, 15),
    }));
    expect(dimensions.width, JSON.stringify(dimensions.overflow)).toBeLessThanOrEqual(320);
  }
});

test("Capacitor visual fixture keeps native sign-in and five native tabs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:4184/?apk=1");
  await expect(page.locator(".m-auth")).toBeVisible();
  await expect(page.locator(".public-qadr")).toHaveCount(0);
  await page.getByRole("button", { name: /explore the demo/i }).click();
  await expect(page.locator(".m-dock-pill").getByRole("button")).toHaveText(["Home", "Activity", "Accounts", "Insights", "More"]);
  await expect(page.locator(".web-workspace")).toHaveCount(0);
});
