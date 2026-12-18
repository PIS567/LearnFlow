import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { validateBackup, backupTables } from "@learnflow/schemas";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function exportFile(page: Page) {
  await button(page, "数据管理").click();
  const pending = page.waitForEvent("download");
  await button(page, "导出 JSON 备份").click();
  const text = await readFile(await (await pending).path(), "utf8");
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  return text;
}
test("V0.1 private offline learning cycle survives clean profile restore", async ({
  page,
  browser,
  context,
}) => {
  test.setTimeout(70000);
  await page.goto("/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.close();
  await context.setOffline(true);
  const p = await context.newPage();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.clock.install({ time: new Date(2026, 11, 16, 10) });
  await p.goto("/projects");
  await button(p, "创建第一个项目").click();
  await p.getByLabel("项目名称", { exact: true }).fill("离线阅读");
  await p
    .getByLabel("学习类别", { exact: true })
    .selectOption({ label: "阅读" });
  await button(p, "保存项目").click();
  const tab = (name: string) =>
    p
      .getByRole("navigation", { name: "项目分页" })
      .getByRole("link", { name, exact: true })
      .click();
  await tab("项目设置");
  await button(p, "使用类别模板").click();
  await expect(button(p, "编辑指标")).toBeVisible();
  await tab("学习路线");
  await button(p, "批量与依赖").click();
  await p.getByLabel(/每行一个任务/).fill("第一章\n>阅读正文\n>写案例");
  await button(p, "预览变更").click();
  await button(p, "确认变更").click();
  await expect(p.getByRole("article")).toHaveCount(3);
  await p
    .getByRole("article", { name: "阅读正文" })
    .getByRole("link", { name: "开始专注" })
    .click();
  await button(p, "开始计时").click();
  await expect(p.getByText("专注中", { exact: true })).toBeVisible();
  await p.clock.fastForward(1501000);
  await button(p, "跳过").click();
  await p.getByRole("link", { name: "查看学习记录" }).click();
  await button(p, "调整任务分配").click();
  await p.getByRole("checkbox", { name: "写案例" }).check();
  for (const input of await p.getByLabel("分配秒数").all())
    await input.fill("750");
  await button(p, "保存分配").click();
  await expect(p.getByText(/12 分钟 30 秒/)).toHaveCount(2);
  await button(p, "快速记录").click();
  await p.getByLabel(/学习时长/).fill("20");
  await p.getByLabel("完成内容").fill("概念模型");
  await p.getByLabel(/本次增加/).fill("20");
  await button(p, "展开完整记录").click();
  await p.getByLabel("学习成果").fill("举出两种映射");
  await button(p, "保存记录").click();
  await expect(p.getByText(/举出两种映射/)).toBeVisible();
  await p.getByRole("link", { name: "首页", exact: true }).click();
  await expect(p.locator(".stats")).toContainText("45 分钟");
  await expect(p.getByText(/完整番茄 1 个/)).toBeVisible();
  await p.goto("/records");
  await expect(p.getByText(/举出两种映射/)).toBeVisible();
  const text = await exportFile(p),
    source = validateBackup(JSON.parse(text));
  expect(source.counts.activities).toBe(2);
  expect(source.counts.events).toBe(1);
  expect(source.data.logs[0].mastery).toBeNull();
  const dest = await browser.newPage();
  try {
    await dest.goto("/");
    await button(dest, "数据管理").click();
    await dest.getByLabel("选择 JSON 备份").setInputFiles({
      name: "example.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
    await button(dest, "确认恢复").click();
    await dest.getByText("刷新查看").click();
    await expect(
      dest.getByRole("link", { name: "离线阅读", exact: true }),
    ).toBeVisible();
    const restored = validateBackup(JSON.parse(await exportFile(dest)));
    for (const key of backupTables)
      for (const row of source.data[key])
        row.workspaceId = restored.workspaceId;
    expect(restored.data).toEqual(source.data);
    await dest.getByRole("link", { name: "离线阅读", exact: true }).click();
    await expect(dest.getByText(/^20\s+页/)).toBeVisible();
  } finally {
    await dest.close();
  }
});
test("all appearance choices remain operable at tablet and phone widths", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".stats")).toBeVisible();
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await button(page, "外观设置").click();
    for (const skin of [
      "Glass Light",
      "Glass Dark",
      "Warm Glass",
      "Nature Glass",
      "Nature Organic",
    ]) {
      await page.getByRole("radio", { name: skin, exact: true }).check();
      for (const [mode, css] of [
        ["浅色", "light"],
        ["深色", "dark"],
      ]) {
        await page.getByRole("radio", { name: mode, exact: true }).check();
        await expect(page.locator("html")).toHaveCSS("color-scheme", css);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      }
    }
    await page.keyboard.press("Escape");
  }
});

test("two tabs finishing a custom timer commit one session and one activity", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  const start = new Date("2026-12-16T01:00:00Z");
  for (const tab of [page, other]) await tab.clock.setFixedTime(start);
  await page.goto("/focus");
  await page.getByLabel("专注分钟").fill("7");
  await page.getByLabel("休息分钟").fill("2");
  await button(page, "开始计时").press("Enter");
  await expect(page.getByText("专注中", { exact: true })).toBeVisible();
  await other.goto("/focus");
  await expect(other.locator(".digits")).toHaveText("07:00");
  for (const tab of [page, other])
    await tab.clock.setFixedTime(new Date(start.getTime() + 90000));
  await Promise.all(
    [page, other].map((p) => button(p, "结束并保存").press("Enter")),
  );
  for (const tab of [page, other])
    await expect(tab.getByText("已提前结束", { exact: true })).toBeVisible();
  const backup = validateBackup(JSON.parse(await exportFile(page)));
  expect(backup.counts.sessions).toBe(1);
  expect(backup.counts.activities).toBe(1);
  expect(backup.data.activities[0].durationSeconds).toBe(90);
  expect(backup.data.events).toHaveLength(0);
});
