import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("responsive navigation, opaque modal and one write for repeated keyboard submission", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/categories");
  await expect(page.getByRole("navigation")).toHaveCSS("position", "fixed");
  await page.setViewportSize({ width: 768, height: 900 });
  const toggle = page.getByRole("button", { name: "展开或收起导航" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(page.getByRole("navigation")).toHaveCSS("width", "72px");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addStyleTag({ content: "* {backdrop-filter:none !important;}" });
  const trigger = page.getByRole("button", { name: "新建类别" });
  await expect(trigger).toBeEnabled();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCSS("background-color", /rgb\(/);
  await page.getByLabel("类别名称").fill("键盘练习");
  await page.getByLabel("默认指标").fill("时长");
  await page.getByLabel("单位").fill("分钟");
  await page.locator("dialog form").evaluate((el) => {
    const form = el as HTMLFormElement;
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(
    page.getByRole("button", { name: "编辑键盘练习" }),
  ).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: /自定义类别/ }).click();
  await expect(page.getByRole("button", { name: "编辑键盘练习" })).toHaveCount(
    1,
  );
});

test("first deep link installs a root worker; closed pages reopen directly offline at phone width", async ({
  page,
  context,
  baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/projects/00000000-0000-4000-8000-000000000001");
  await expect(
    page.getByRole("heading", { name: "项目已移除或不存在" }),
  ).toBeVisible();
  await page.waitForFunction(
    () =>
      navigator.serviceWorker.controller?.scriptURL ===
      location.origin + "/sw.js",
  );
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await page.getByRole("link", { name: "学习类别", exact: true }).click();
  await expect(page.getByRole("heading", { name: "学习类别" })).toBeVisible();
  await page.getByRole("link", { name: "专注", exact: true }).click();
  await expect(page.getByRole("heading", { name: "专注学习" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.close();
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto(baseURL + "/projects");
  await expect(
    offline.getByRole("heading", { name: "学习项目", exact: true }),
  ).toBeVisible();
});
test("theme controls work by keyboard and restore preferences across pages", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  const opener = page.getByRole("button", { name: "外观设置" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("radio", { name: "Warm Glass" }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("radio", { name: "Warm Glass" })).toBeChecked();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await page.getByRole("radio", { name: "深色", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.close();
  const next = await context.newPage();
  await next.goto("/");
  await next.getByRole("button", { name: "外观设置" }).click();
  await expect(next.getByRole("radio", { name: "Warm Glass" })).toBeChecked();
  await expect(next.getByRole("radio", { name: "深色" })).toBeChecked();
  await next.evaluate(() =>
    localStorage.setItem("learnflow.appearance.v1", "{"),
  );
  await next.reload();
  await next.getByRole("button", { name: "外观设置" }).click();
  await expect(next.getByRole("radio", { name: "Glass Light" })).toBeChecked();
});
test("failed production shell update keeps the old active worker and saved learning data", async ({
  page,
  context,
  baseURL,
}) => {
  let fail = false;
  const server = createServer(async (req, res) => {
    try {
      const path = req.url ?? "/";
      if (path === "/missing-update.js") {
        res.writeHead(503).end();
        return;
      }
      const upstream = await fetch(new URL(path, baseURL));
      let body = await upstream.text();
      if (path === "/sw.js" && fail)
        body = body
          .replace("const assets = [", 'const assets = ["/missing-update.js",')
          .replace(
            "const name = prefix +",
            'const name = prefix + "test-update" +',
          );
      res
        .writeHead(upstream.status, {
          "content-type": upstream.headers.get("content-type") ?? "text/plain",
          "cache-control": "no-store",
        })
        .end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  try {
    await page.goto(origin + "/categories");
    await page.getByRole("button", { name: "新建类别" }).click();
    await page.getByLabel("类别名称").fill("更新演练");
    await page.getByLabel("默认指标").fill("作品");
    await page.getByLabel("单位").fill("件");
    await page.getByRole("button", { name: "保存类别" }).click();
    await expect(
      page.getByRole("button", { name: "编辑更新演练" }),
    ).toBeVisible();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    fail = true;
    await page.getByRole("link", { name: "项目", exact: true }).click();
    await page.getByRole("button", { name: "新建项目", exact: true }).click();
    await page.getByLabel("项目名称", { exact: true }).fill("更新前的学习项目");
    await page
      .getByLabel("学习类别", { exact: true })
      .selectOption({ label: "更新演练" });
    await page.getByRole("button", { name: "保存项目" }).click();
    await expect(
      page.getByRole("heading", { name: "更新前的学习项目" }),
    ).toBeVisible();
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await expect(page.getByText(/更新失败，当前版本/)).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "更新前的学习项目" }),
    ).toBeVisible();
    await expect(page.getByText("更新演练", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "首页", exact: true }).click();
    await page.getByRole("link", { name: "学习类别", exact: true }).click();
    await page.getByRole("button", { name: /自定义类别/ }).click();
    await expect(
      page.getByRole("button", { name: "编辑更新演练" }),
    ).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("organic default, system scheme, external changes and failed preference writes", async ({
  page,
  context,
}) => {
  const key = "learnflow.appearance.v1";
  await page.goto("/projects");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-skin", "nature-organic");
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveCSS("color-scheme", "dark");
  const peer = await context.newPage();
  await peer.goto("/projects");
  await peer.evaluate(
    (k) =>
      localStorage.setItem(
        k,
        JSON.stringify({ skin: "nature-glass", appearance: "light" }),
      ),
    key,
  );
  await expect(html).toHaveAttribute("data-skin", "nature-glass");
  await page.getByRole("button", { name: "外观设置" }).click();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = write;
      throw Error("quota");
    };
  });
  await page.getByText("Nature Organic Dark", { exact: true }).click();
  await expect(page.getByText(/保存失败/)).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toContain(
    "nature-glass",
  );
  await page.getByText("重试", { exact: true }).click();
  await page.reload();
  await expect(html).toHaveAttribute("data-skin", "nature-organic");
  await expect(html).toHaveCSS("color-scheme", "dark");
});

test("unreadable preferences keep original data and support a fresh read", async ({
  page,
}) => {
  const key = "learnflow.appearance.v1";
  await page.goto("/");
  await page.evaluate((k) => localStorage.setItem(k, "{"), key);
  await page.reload();
  await page.getByRole("button", { name: "外观设置" }).click();
  const retry = page.getByText("重新读取外观", { exact: true });
  await expect(retry).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe("{");
  await page.evaluate((k) => {
    localStorage.setItem(
      k,
      JSON.stringify({ skin: "warm-glass", appearance: "dark" }),
    );
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === k) {
        Storage.prototype.getItem = get;
        throw Error("denied");
      }
      return get.call(this, key);
    };
  }, key);
  await retry.click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-skin",
    "glass-light",
  );
  await retry.click();
  await expect(page.locator("html")).toHaveAttribute("data-skin", "warm-glass");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
});
