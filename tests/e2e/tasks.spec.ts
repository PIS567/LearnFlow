import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { validateBackup } from "@learnflow/schemas";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) =>
  page.getByRole("article", { name, exact: true });
async function open(page: Page) {
  await page.goto("/projects");
  await button(page, "创建第一个项目").click();
  await page.getByLabel("项目名称", { exact: true }).fill("Python");
  await page
    .getByLabel("学习类别", { exact: true })
    .selectOption({ label: "编程" });
  await button(page, "保存项目").click();
  await page.getByRole("link", { name: "学习路线", exact: true }).click();
  await expect(button(page, "添加任务")).toBeVisible();
}
async function menu(page: Page, name: string, op: string) {
  const task = row(page, name);
  const action = task.getByRole("button", { name: op, exact: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const expanded = await task.locator("details").getAttribute("open");
  if (expanded === null) await task.getByText("详情与操作").click();
  await action.click();
}
async function add(page: Page, name: string, parent?: string) {
  if (parent) await menu(page, parent, "添加子任务");
  else await button(page, "添加任务").click();
  await page.getByLabel("任务名称").fill(name);
  await button(page, "保存任务").click();
  await expect(row(page, name)).toBeFocused();
}
async function complete(page: Page, name: string) {
  await row(page, name)
    .getByRole("button", { name: "完成", exact: true })
    .click();
  await button(page, "确认完成").click();
}
async function exportData(page: Page) {
  await button(page, "数据管理").click();
  const download = page.waitForEvent("download");
  await button(page, "导出 JSON 备份").click();
  const text = await readFile(await (await download).path(), "utf8");
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  return validateBackup(JSON.parse(text));
}
test("mobile offline tree, confirmation, reopening, keyboard sorting and archived branches", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await open(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await add(page, "基础");
  await add(page, "函数", "基础");
  await add(page, "对象", "基础");
  await row(page, "对象").getByText("详情与操作").click();
  await row(page, "对象").getByRole("button", { name: "上移" }).press("Enter");
  await expect(row(page, "对象")).toBeFocused();
  await page.reload();
  await expect(page.locator("article h3")).toHaveText(["基础", "对象", "函数"]);
  await menu(page, "函数", "归档");
  await button(page, "确认归档").click();
  await menu(page, "对象", "开始任务");
  await complete(page, "对象");
  await expect(row(page, "基础")).toContainText("待确认");
  await button(page, "确认父任务").click();
  await button(page, "取消").click();
  await expect(row(page, "基础")).toContainText("待确认");
  await button(page, "确认父任务").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "确认父任务" })
    .click();
  await expect(row(page, "基础")).toContainText("已完成");
  await row(page, "对象").getByRole("button", { name: "重新开启" }).click();
  await page.getByLabel(/恢复完成前状态/).check();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "重新开启" })
    .click();
  await expect(row(page, "基础")).toContainText("进行中");
  await expect(row(page, "对象")).toContainText("进行中");
  await page.getByText(/已归档和已删除的任务/).click();
  await button(page, "恢复").click();
  await expect(row(page, "函数")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  const backup = await exportData(page);
  expect(backup.formatVersion).toBe(6);
  expect(backup.data.occurrences).toHaveLength(2);
  expect(backup.data.occurrences.every((o) => o.history[0].reopenedAt)).toBe(
    true,
  );
});
test("drag, reject stale parent confirmation and roll back all changes on the final write", async ({
  page,
  context,
}) => {
  await open(page);
  await add(page, "基础");
  await add(page, "进阶");
  await row(page, "进阶").locator("[draggable]").dragTo(row(page, "基础"));
  await expect(page.locator("article h3")).toHaveText(["进阶", "基础"]);
  await add(page, "函数", "基础");
  const initial = await exportData(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "occurrences") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("quota", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await complete(page, "函数");
  await expect(page.getByRole("dialog")).toContainText("保存失败");
  await button(page, "取消").click();
  expect((await exportData(page)).data).toEqual(initial.data);
  await complete(page, "函数");
  await button(page, "确认父任务").click();
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(row(other, "基础")).toContainText("待确认");
  await add(other, "变量", "基础");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "确认父任务" })
    .click();
  await expect(page.getByRole("dialog")).toContainText("其他页面更改");
  await button(page, "重新加载").click();
  await expect(row(page, "变量")).toBeVisible();
  await expect(row(page, "基础")).toContainText("进行中");
  await expect(button(page, "确认父任务")).toHaveCount(0);
});
test("threshold and checklist never auto-complete", async ({ page }) => {
  await open(page);
  for (const mode of ["METRIC", "CHECKLIST"]) {
    await button(page, "添加任务").click();
    await page.getByLabel("任务名称").fill(mode);
    await page.getByLabel("叶子完成方式").selectOption(mode);
    if (mode === "CHECKLIST")
      await page.getByLabel("验收清单（每行一项）").fill("举例\n复述");
    await button(page, "保存任务").click();
    await row(page, mode)
      .getByRole("button", { name: "完成", exact: true })
      .click();
    const submit = button(page, "确认完成");
    if (mode === "METRIC") {
      await page.getByLabel(/核对当前值/).fill("0");
      await expect(submit).toBeDisabled();
      await page.getByLabel(/核对当前值/).fill("1");
      await expect(page.getByRole("dialog")).toContainText("已达标");
    } else {
      await page.getByLabel("举例").check();
      await expect(submit).toBeDisabled();
      await page.getByLabel("复述").check();
    }
    await expect(row(page, mode)).toContainText("待办");
    await submit.click();
    await expect(row(page, mode)).toContainText("已完成");
  }
});

test("move by keyboard, edit, delete and restore execution history in a clean profile", async ({
  page,
  browser,
}) => {
  await open(page);
  await add(page, "章节");
  await add(page, "草稿");
  await menu(page, "草稿", "编辑");
  await page.getByLabel("任务名称").fill("练习");
  await page.getByLabel("预计分钟").fill("15");
  await page.getByLabel("截止时间").fill("2027-04-19T11:30");
  await button(page, "保存任务").click();
  await expect(row(page, "练习")).toBeFocused();
  await menu(page, "练习", "移动");
  await page.getByLabel("移到").selectOption({ label: "章节 下" });
  await button(page, "移动任务").press("Enter");
  await expect(row(page, "练习")).toBeFocused();
  await expect(row(page, "练习")).toContainText("第 2 层");
  await complete(page, "练习");
  await menu(page, "章节", "删除");
  await button(page, "确认删除").click();
  await expect(page.getByRole("article")).toHaveCount(0);
  const data = await exportData(page);
  expect(data.data.nodes.find((t) => t.title === "练习")).toMatchObject({
    estimatedMinutes: 15,
    dueAt: expect.stringMatching(/Z$/),
  });
  const target = await browser.newPage();
  try {
    await target.goto("/projects");
    await button(target, "数据管理").click();
    await target.getByLabel("选择 JSON 备份").setInputFiles({
      name: "tasks.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
    await button(target, "确认恢复").click();
    await button(target, "刷新查看").click();
    await target.getByRole("link", { name: "Python" }).click();
    await target.getByRole("link", { name: "学习路线", exact: true }).click();
    await target.getByText(/已归档和已删除的任务/).click();
    await button(target, "恢复").click();
    await expect(row(target, "章节")).toContainText("待确认");
    await expect(row(target, "练习")).toContainText("已完成");
    const after = await exportData(target);
    expect(after.data.occurrences).toEqual(
      data.data.occurrences.map((t) => ({
        ...t,
        workspaceId: after.workspaceId,
      })),
    );
  } finally {
    await target.close();
  }
});
