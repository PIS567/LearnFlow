import { expect, test } from "@playwright/test";

test("full learning loop: AI import, progress logging, mastery, task toggle, focus timer, and backup", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "今日学习" })).toBeVisible();

  // 1. Try AI Plan one-click import using built-in sample
  await page.getByRole("button", { name: /试用 AI 计划导入/ }).click();
  await page.getByRole("button", { name: "载入示例" }).click();
  await expect(
    page.getByRole("heading", { name: /将创建 6 条任务/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "确认创建项目" }).click();

  await expect(page).toHaveURL(/\/projects\/.+/);
  await expect(
    page.getByRole("heading", { name: "精读《设计心理学》" }),
  ).toBeVisible();

  // 2. Log +20 and +15 pages -> expect 35 / 300 (12%)
  await page.getByLabel("进度数值").fill("20");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await expect(page.getByText("已完成 7%")).toBeVisible();

  await page.getByLabel("进度数值").fill("15");
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await expect(page.getByText("已完成 12%")).toBeVisible();
  await expect(page.getByText("35")).toBeVisible();

  // 3. Set independent mastery rating 4/5
  await page.getByRole("button", { name: "掌握度 4 分" }).click();
  await expect(page.getByText("4 / 5")).toBeVisible();

  // 4. Add a task and 1-click toggle done
  await page.getByLabel("新任务标题").fill("写下阅读总结");
  await page.getByRole("button", { name: "添加" }).click();
  await expect(page.getByText("学习任务（0/7）")).toBeVisible();

  await page.getByText("写下阅读总结").click();
  await expect(page.getByText("学习任务（1/7）")).toBeVisible();

  // 5. Start a stopwatch focus session, wait briefly, finish & save
  await page.getByRole("link", { name: "开始专注" }).first().click();
  await expect(page).toHaveURL(/\/focus\?projectId=/);
  await page.getByRole("button", { name: "正计时" }).click();
  await page.getByRole("button", { name: "开始专注" }).click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "结束并保存" }).click();
  await expect(page.getByText(/本轮专注已保存/)).toBeVisible();
  await page.getByRole("button", { name: "跳过" }).click();

  // 6. Verify Home dashboard reflects today's activity
  await page.getByRole("link", { name: "首页" }).click();
  await expect(page.getByText("精读《设计心理学》").first()).toBeVisible();
  await expect(page.getByText("1 项")).toBeVisible();

  // 7. Verify backup modal exports JSON
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "数据备份" }).click();
  await page.getByRole("button", { name: "导出 JSON 备份" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^learnflow-backup-.*\.json$/);
  await page.getByRole("button", { name: "关闭" }).click();

  // 8. Check 390px mobile layout has no horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "项目" }).click();
  await expect(page.getByRole("heading", { name: "学习项目" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
});
