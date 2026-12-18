import { test, expect } from "@playwright/test";
test("decomposes a local goal and preserves the child after deleting the parent", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/goals");
  await page.getByRole("button", { name: "新建目标" }).click();
  await page.getByLabel("目标名称").fill("阅读年度目标");
  await page.getByLabel("开始日期").fill("2026-01-01");
  await page.getByLabel("截止日期").fill("2026-12-31");
  await page.getByRole("button", { name: "保存目标" }).click();
  await expect(
    page.getByRole("heading", { name: "阅读年度目标" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "拆解子目标" }).click();
  await page.getByLabel("目标名称").fill("第一季阅读");
  await page.getByLabel("截止日期").fill("2026-03-31");
  await page.getByRole("button", { name: "保存目标" }).click();
  await page.getByRole("link", { name: "阅读年度目标" }).click();
  await page.getByRole("button", { name: "删除目标", exact: true }).click();
  await page.getByRole("button", { name: "确认删除目标" }).click();
  await expect(page.getByRole("link", { name: "第一季阅读" })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true },
        ),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("link", { name: "第一季阅读" }).click();
  await expect(page.getByText("父目标删除", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "阅读年度目标" })).toHaveCount(0);
});
