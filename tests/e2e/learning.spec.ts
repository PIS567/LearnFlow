import { test, expect, type Page } from "@playwright/test";
async function create(page: Page) {
  await page.goto("/projects");
  await page.getByText("创建第一个项目", { exact: true }).click();
  await page.getByLabel("项目名称", { exact: true }).fill("阅读案例");
  await page
    .getByLabel("学习类别", { exact: true })
    .selectOption({ label: "阅读" });
  await page.getByText("保存项目", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "阅读案例" })).toBeVisible();
}
test("five project pages, atomic batch, blocked progress and offline multi-task learning", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await create(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const tab = (name: string) =>
    page
      .getByRole("navigation", { name: "项目分页" })
      .getByRole("link", { name, exact: true })
      .click();
  await expect(page.getByText("主指标进度")).toBeVisible();
  await tab("项目设置");
  await button("使用类别模板").click();
  await expect(button("编辑指标")).toBeVisible();
  await tab("学习路线");
  await button("批量与依赖").click();
  await page.getByLabel(/每行一个任务/).fill("第一章\n>概念\n>应用");
  await button("预览变更").click();
  await button("确认变更").click();
  await expect(page.getByRole("article")).toHaveCount(3);
  await button("批量与依赖").click();
  await page
    .getByRole("combobox", { name: "前置任务", exact: true })
    .selectOption({ label: "概念" });
  await page.getByLabel("后续任务").selectOption({ label: "应用" });
  await button("预览变更").click();
  await button("确认变更").click();
  await expect(page.getByText(/等待前置/)).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await button("快速记录").click();
  await page.getByLabel("完成内容").fill("阅读笔记示例");
  await page.getByText(/关联任务/).click();
  await page.getByRole("checkbox", { name: "概念" }).check();
  await page.getByRole("checkbox", { name: "应用" }).check();
  await page.getByLabel("概念 分配分钟").fill("15");
  await page.getByLabel("应用 分配分钟").fill("10");
  await page.getByLabel(/本次增加/).fill("20");
  await button("保存记录").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await tab("学习记录");
  await page.reload();
  await expect(page.getByText("阅读笔记示例")).toHaveCount(1);
  await tab("数据分析");
  await expect(page.getByText(/20\s+页/)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("focus modes, paused reload and independent rest", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T10:00:00Z") });
  await page.goto("/focus");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("50 + 10");
  await expect(page.locator(".digits")).toHaveText("50:00");
  await click("25 + 5");
  await click("开始计时");
  await expect(page.getByText("专注中", { exact: true })).toBeVisible();
  await click("专注模式");
  await click("暂停");
  await expect(page.getByText("已暂停", { exact: true })).toBeVisible();
  await page.reload();
  await click("继续");
  await expect(page.getByText("专注中", { exact: true })).toBeVisible();
  await page.clock.fastForward(1600000);
  await click("跳过");
  await expect(page.getByText(/有效专注.*25 分钟/)).toBeVisible();
  await click("开始 5 分钟休息");
  await expect(page.getByText("休息中", { exact: true })).toBeVisible();
  await click("打断");
  await expect(page.getByText(/已提前结束/)).toBeVisible();
});

test("full record and independent journal share a timeline", async ({
  page,
}) => {
  await create(page);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("link", { name: "学习记录", exact: true }).click();
  await click("完整记录");
  await page.getByLabel("学习内容").fill("章节梳理");
  await page.getByLabel("学习成果").fill("总结了三个例子");
  await page.getByRole("combobox", { name: "掌握程度" }).selectOption("4");
  await click("保存记录");
  await expect(page.getByText(/总结了三个例子/)).toBeVisible();
  await expect(page.getByText("章节梳理", { exact: true })).toHaveCount(1);
  await page.getByRole("link", { name: "记录", exact: true }).click();
  await expect(page.getByText(/掌握程度.*4/)).toBeVisible();
  await click("写独立日志");
  await page.getByLabel("学习内容").fill("独立心得");
  await click("保存日志");
  await page.reload();
  await expect(page.getByText("独立心得")).toBeVisible();
});

test("offline dashboard uses a single learning activity, links and local preferences", async ({
  page,
  context,
}) => {
  await create(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await page.getByRole("button", { name: "快速记录" }).click();
  await page.getByLabel("完成内容").fill("离线工作台");
  await page.getByLabel(/学习时长/).fill("20");
  await page.getByRole("button", { name: "保存记录" }).click();
  await expect(page.getByText("离线工作台")).toBeVisible();
  await page.reload();
  await expect(page.locator(".stats")).toContainText("20 分钟");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.getByRole("link", { name: "阅读案例" }).click();
  await expect(page.getByRole("heading", { name: "主指标进度" })).toBeVisible();
});

test("five touch targets support keyboard navigation and enlarged text", async ({
  page,
}, info) => {
  await create(page);
  const nav = page.getByRole("navigation", { name: "项目分页" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.emulateMedia({
      colorScheme: width === 390 || width === 1024 ? "dark" : "light",
    });
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "100%"),
    );
    await info.attach("overview-" + width + ".png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    const links = nav.getByRole("link");
    await expect(links).toHaveCount(5);
    expect(
      await links.evaluateAll((all) =>
        all.every(
          (el) =>
            el.getBoundingClientRect().height >= 44 && el.clientWidth >= 44,
        ),
      ),
    ).toBe(true);
    await links.first().focus();
    for (let i = 1; i < 5; i++) {
      await page.keyboard.press("Tab");
      await expect(links.nth(i)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(links.nth(i)).toHaveAttribute("aria-current", "page");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await links.first().press("Enter");
    await expect(links.first()).toHaveAttribute("aria-current", "page");
  }
});

test("explicit project progress does not manufacture activity or duplicate a double submission", async ({
  page,
}) => {
  await create(page);
  const nav = page.getByRole("navigation", { name: "项目分页" });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav.getByText("项目设置").click();
  await click("使用类别模板");
  await click("记进度");
  await page.getByLabel(/本次增加/).fill("10");
  await page.getByRole("button", { name: "保存记录" }).evaluate((b) => {
    if (b instanceof HTMLButtonElement) {
      b.click();
      b.click();
    }
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await nav.getByText("概览").click();
  await expect(page.getByText(/^10\s+页/)).toBeVisible();
  await expect(page.getByText(/累计学习\s+0\s+秒/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^10\s+页/)).toBeVisible();
});
