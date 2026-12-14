import { test, expect } from "@playwright/test";
const testUrl = "http://127.0.0.1:4372";
test.beforeEach(async ({ page }) => {
  await page.goto(testUrl);
  await page.waitForFunction(() => !!window.storageChecks);
});
test("Dexie satisfies the same project and task contracts as memory", async ({
  page,
}) => {
  await page.evaluate(() => window.storageChecks.contract());
});
test("project lifecycle survives closing and reopening IndexedDB", async ({
  page,
}) => {
  expect(
    await page.evaluate(() => window.storageChecks.projectLifecycle()),
  ).toEqual({
    found: true,
    status: "PAUSED",
    title: "第二首曲子",
    remaining: 0,
  });
});
test("two tabs atomically initialize the same identity and nine templates", async ({
  page,
  context,
}) => {
  const next = await context.newPage();
  await next.goto(testUrl);
  await next.waitForFunction(() => !!window.storageChecks);
  const [a, b] = await Promise.all(
    [page, next].map((tab) =>
      tab.evaluate(() => window.storageChecks.initialize("concurrent")),
    ),
  );
  expect(a.ids).toHaveLength(9);
  expect(b).toEqual(a);
});
test("failed initialization rolls back the identity and all seeds", async ({
  page,
}) => {
  expect(
    await page.evaluate(() => window.storageChecks.failedBootstrap()),
  ).toBe(true);
});
test("quota failure rolls back, retry persists after reopening", async ({
  page,
}) => {
  expect(
    await page.evaluate(() => window.storageChecks.failedWriteThenRetry()),
  ).toEqual({ failure: "QuotaExceededError", beforeRetry: 0, title: "阅读" });
});
