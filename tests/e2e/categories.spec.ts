import { test, expect, chromium } from "@playwright/test";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("a failed IndexedDB write keeps the draft and only confirms a successful retry", async ({
  page,
}) => {
  await page.goto("/categories");
  await page.getByRole("button", { name: "新建类别" }).click();
  await page.getByLabel("类别名称").fill("绘画");
  await page.getByLabel("默认指标").fill("完成作品");
  await page.getByLabel("单位").fill("幅");
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "categories") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("模拟配额不足", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await page.getByRole("button", { name: "保存类别" }).click();
  await expect(page.getByRole("alert")).toContainText("未能保存到本机");
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByLabel("类别名称")).toHaveValue("绘画");
  await page.getByRole("button", { name: "保存类别" }).click();
  await expect(page.getByRole("status")).toContainText("已保存到本机");
  await expect(page.getByRole("button", { name: "编辑绘画" })).toHaveCount(1);
});
test("create offline, reopen the browser, edit the category and keep it after reload", async ({
  baseURL,
}, info) => {
  // Chromium writes deeply nested cache paths inside the profile on Windows.
  await using profile = await mkdtempDisposable(join(tmpdir(), "lf-e2e-"));
  let context = await chromium.launchPersistentContext(profile.path, {
    channel: info.project.use.channel,
    viewport: { width: 320, height: 740 },
  });
  try {
    let page = await context.newPage();
    await page.goto(baseURL! + "/categories");
    await expect(page.getByRole("button", { name: "查看阅读" })).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByText("跳到主要内容")).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: "查看阅读" }).click();
    await expect(page.getByText("已读页数（页）")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "查看阅读" })).toBeFocused();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.getByRole("button", { name: "新建类别" }).click();
    await page.getByLabel("类别名称").fill("练琴");
    await page.getByLabel("图标", { exact: true }).selectOption("music");
    await page.getByLabel("默认指标").fill("练习时长");
    await page.getByLabel("计量方式").selectOption("DURATION");
    await page.getByLabel("单位").fill("分钟");
    await page.getByLabel("初始任务").fill("练习音阶");
    await page.getByRole("button", { name: "保存类别" }).click();
    await expect(page.getByRole("status")).toContainText("已保存到本机");
    await context.close();

    context = await chromium.launchPersistentContext(profile.path, {
      channel: info.project.use.channel,
      offline: true,
    });
    page = await context.newPage();
    await page.goto(baseURL! + "/categories");
    await page.getByRole("button", { name: /自定义类别/ }).click();
    await page.getByRole("button", { name: "编辑练琴" }).click();
    await expect(page.getByLabel("初始任务")).toHaveValue("练习音阶");
    await page.getByLabel("类别名称").fill("阅读");
    await page.getByRole("button", { name: "保存类别" }).click();
    await expect(page.getByRole("alert")).toContainText("此名称已被使用");
    await expect(page.getByLabel("默认指标")).toHaveValue("练习时长");
    await page.getByLabel("类别名称").fill("古琴");
    await page.getByRole("button", { name: "保存类别" }).click();
    await expect(page.getByRole("button", { name: "编辑古琴" })).toBeFocused();
    await page.reload();
    await page.getByRole("button", { name: /自定义类别/ }).click();
    await expect(page.getByRole("button", { name: "编辑古琴" })).toBeVisible();
  } finally {
    await context.close();
  }
});
