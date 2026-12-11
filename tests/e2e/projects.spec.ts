import { test, expect, type Page } from "@playwright/test";

async function openForm(page: Page, title: string) {
  await page.getByRole("button", { name: "新建项目", exact: true }).click();
  await page.getByLabel("项目名称", { exact: true }).fill(title);
}
async function actions(page: Page, title: string) {
  const summary = page.getByLabel(title + "的更多操作", { exact: true });
  if (
    !(await summary.evaluate(
      (el) => (el.parentElement as HTMLDetailsElement).open,
    ))
  )
    await summary.click();
  return page
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
}
async function choose(page: Page, choices: string[]) {
  await page.getByRole("button", { name: /^筛选/ }).click();
  for (const label of choices)
    await page.getByRole("checkbox", { name: label, exact: true }).check();
  await page.getByRole("button", { name: /显示 .* 个项目/ }).click();
}
for (const width of [320, 1280]) {
  test(
    "offline project lifecycle and both empty states at " + width + "px",
    async ({ page, context }) => {
      await page.setViewportSize({ width, height: 760 });
      await page.goto("/projects");
      await expect(
        page.getByRole("heading", { name: "还没有学习项目" }),
      ).toBeVisible();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await context.setOffline(true);
      const create = page.getByRole("button", { name: "创建第一个项目" });
      await create.focus();
      await page.keyboard.press("Enter");
      await page.getByLabel("项目名称", { exact: true }).fill("Piano A");
      await page
        .getByLabel("学习类别", { exact: true })
        .selectOption({ label: "技能" });
      await page.getByLabel("学习目标").fill("每天一首");
      await page.getByRole("button", { name: "保存项目" }).click();
      await expect(
        page.getByRole("heading", { name: "Piano A" }),
      ).toBeVisible();
      const detail = page.url();
      await page.reload();
      await expect(page.getByText("每天一首")).toBeVisible();
      await page.getByRole("button", { name: "返回项目" }).click();
      let card = await actions(page, "Piano A");
      await card.getByRole("button", { name: "编辑" }).click();
      await page.getByLabel("项目名称", { exact: true }).fill("Piano B");
      await page.getByRole("button", { name: "保存项目" }).click();
      await page.getByRole("searchbox").fill("  pIaNo ");
      await choose(page, ["技能", "进行中"]);
      await page.getByRole("button", { name: "列表视图" }).click();
      await expect(page.getByRole("article")).toHaveCount(1);
      card = await actions(page, "Piano B");
      await card.getByRole("button", { name: "归档" }).click();
      await expect(
        page.getByRole("heading", { name: "没有符合条件的项目" }),
      ).toBeVisible();
      const reset = page.getByRole("button", { name: "清除筛选", exact: true });
      await reset.focus();
      await page.keyboard.press("Enter");
      await choose(page, ["技能", "已归档"]);
      card = await actions(page, "Piano B");
      await card.getByRole("button", { name: "恢复" }).click();
      await page.getByRole("button", { name: "清除筛选", exact: true }).click();
      card = await actions(page, "Piano B");
      await card.getByRole("button", { name: "删除", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Piano B");
      await expect(dialog).toContainText("关联学习记录");
      await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(card).toBeVisible();
      await card.getByRole("button", { name: "删除", exact: true }).click();
      await dialog.getByRole("button", { name: "确认删除" }).click();
      await expect(
        page.getByRole("heading", { name: "还没有学习项目" }),
      ).toBeVisible();
      await page.goto(detail);
      await expect(
        page.getByRole("heading", { name: "项目已移除或不存在" }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );
}
test("project draft survives write failure and repeat submission commits one project", async ({
  page,
}) => {
  await page.goto("/projects");
  await openForm(page, "读诗");
  await page.getByRole("button", { name: "新建学习类别" }).click();
  await page.getByLabel("类别名称").fill("古诗词");
  await page.getByLabel("默认指标").fill("背诵");
  await page.getByLabel("单位", { exact: true }).fill("首");
  await page.getByRole("button", { name: "保存类别" }).click();
  await expect(
    page.getByLabel("学习类别", { exact: true }).locator("option:checked"),
  ).toHaveText("古诗词");
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      ...args: Parameters<typeof original>
    ) {
      if (this.name === "projects") {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("quota", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await page.getByRole("button", { name: "保存项目" }).click();
  await expect(page.getByRole("alert")).toContainText("未能保存到本机");
  await expect(page.getByLabel("项目名称", { exact: true })).toHaveValue(
    "读诗",
  );
  await page.locator("dialog form").evaluate((el) => {
    const f = el as HTMLFormElement;
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(page.getByRole("heading", { name: "读诗" })).toBeVisible();
  await page.goBack();
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(1);
});
test("back restores combined filters, name sorting, view and scroll position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/projects");
  await openForm(page, "Book 00");
  await page
    .getByLabel("学习类别", { exact: true })
    .selectOption({ label: "阅读" });
  await page.getByRole("button", { name: "保存项目" }).click();
  await expect(page.getByRole("heading", { name: "Book 00" })).toBeVisible();
  // Populate a long list using the row created through the real form as fixture.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("learnflow-local");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("projects", "readwrite");
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore("projects"),
          request = store.getAll();
        request.onsuccess = () => {
          const original = request.result[0];
          for (let i = 1; i <= 32; i++) {
            const id = crypto.randomUUID();
            store.add({
              ...original,
              id,
              data: {
                ...original.data,
                id,
                title: "Book " + String(i).padStart(2, "0"),
                status: i === 32 ? "PAUSED" : "ACTIVE",
              },
            });
          }
        };
      });
    } finally {
      db.close();
    }
  });
  await page.getByRole("button", { name: "返回项目" }).click();
  await page.getByRole("searchbox").fill("book");
  await choose(page, ["阅读", "进行中"]);
  await page.getByLabel("排序").selectOption("title");
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(page.getByRole("article")).toHaveCount(32);
  await expect(page.getByRole("article").first()).toContainText("Book 00");
  const link = page.getByRole("link", { name: "Book 22", exact: true });
  await link.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(500);
  await link.click();
  await expect(page.getByRole("heading", { name: "Book 22" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("searchbox")).toHaveValue("book");
  await expect(page.getByLabel("排序")).toHaveValue("title");
  await expect(page.getByRole("button", { name: "列表视图" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("article")).toHaveCount(32);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
});

test("multiple selections intersect across groups, and cancelling a filter preserves results", async ({
  page,
}) => {
  await page.goto("/projects");
  for (const [title, category] of [
    ["A 语言", "语言"],
    ["B 阅读", "阅读"],
    ["C 技能", "技能"],
  ]) {
    await openForm(page, title);
    await page
      .getByLabel("学习类别", { exact: true })
      .selectOption({ label: category });
    await page.getByRole("button", { name: "保存项目" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.getByRole("button", { name: "返回项目" }).click();
  }
  const card = await actions(page, "B 阅读");
  await card.getByRole("button", { name: "归档" }).click();
  await choose(page, ["阅读", "语言", "进行中", "已归档"]);
  await page.getByLabel("排序").selectOption("title");
  await expect(page.locator("article h2")).toHaveText(["A 语言", "B 阅读"]);
  await page.getByRole("button", { name: /^筛选/ }).click();
  await page.getByRole("checkbox", { name: "技能", exact: true }).check();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(page.locator("article h2")).toHaveText(["A 语言", "B 阅读"]);
});
