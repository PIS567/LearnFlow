import { test, expect, type Page } from "@playwright/test";
import { project } from "../contracts/project-storage";
import { encodeProject } from "@learnflow/schemas";

async function fixture(page: Page, version: number) {
  await page.route("**/fixture", (r) =>
    r.fulfill({ contentType: "text/html", body: "fixture" }),
  );
  await page.goto("/fixture");
  return page.evaluate(
    async ({ version, p }) => {
      const { workspaceId, createdAt } = p;
      const category = {
        ...{ workspaceId, createdAt },
        id: p.categoryId,
        updatedAt: createdAt,
        deletedAt: null,
        version: "1",
        slug: "custom-" + p.categoryId,
        name: "旧类别",
        isSystem: false,
        sortOrder: 9,
        icon: "book",
        color: "#5063AA",
        template: {
          version: 1,
          tasks: [],
          metric: { kind: "COUNT", name: "页数", unit: "页" },
        },
      };
      const node = {
        id: crypto.randomUUID(),
        workspaceId,
        projectId: p.id,
        title: "章节",
      };
      const event = {
        id: crypto.randomUUID(),
        workspaceId,
        projectId: p.id,
        nodeId: node.id,
        value: "999999999999.9901",
      };
      const row = (data: { id: string }) => ({
        id: data.id,
        workspaceId,
        live: 1,
        data,
      });
      const rows: Record<string, unknown> = {
        installation: {
          slot: "local",
          workspaceId,
          createdAt,
          userId: p.createdBy,
          deviceId: crypto.randomUUID(),
        },
        projects: row(p),
        categories: { ...row(category), slug: category.slug },
      };
      if (version === 20)
        Object.assign(rows, { nodes: row(node), events: row(event) });
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("learnflow-local", version);
        req.onupgradeneeded = () => {
          for (const name of [
            "installation",
            "categories",
            "projects",
            ...(version === 20
              ? ["nodes", "events", "metrics", "sessions", "logs"]
              : []),
          ]) {
            const store = req.result.createObjectStore(name, {
              keyPath: name === "installation" ? "slot" : "id",
            });
            if (name !== "installation")
              store.createIndex("[workspaceId+live]", ["workspaceId", "live"]);
            if (name === "categories")
              store.createIndex("[workspaceId+slug]", ["workspaceId", "slug"], {
                unique: true,
              });
            if (rows[name]) store.add(rows[name]);
          }
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          window.addEventListener("release", () => req.result.close());
          resolve();
        };
      });
      return rows;
    },
    {
      version,
      p: {
        ...encodeProject(project),
        settings: { target: "999999999999.9901" },
      },
    },
  );
}
async function snapshot(page: Page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("learnflow-local");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(db.objectStoreNames);
          const rows: Record<string, unknown> = {};
          for (const name of db.objectStoreNames) {
            const read = tx.objectStore(name).getAll();
            read.onsuccess = () => {
              rows[name] =
                name === "categories"
                  ? read.result.find((c) => !c.data.isSystem)
                  : read.result[0];
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve({
              version: db.version,
              rows,
              tables: Array.from(db.objectStoreNames),
            });
          };
        };
      }),
  );
}
for (const version of [10, 20])
  test(
    "blocked upgrade and reopen from " + version,
    async ({ page, context }) => {
      const rows = await fixture(page, version);
      const next = await context.newPage();
      await next.goto("/projects");
      await expect(next.getByText(/升级正在等待/)).toBeVisible();
      await page.close();
      await expect(next.getByText(/升级正在等待/)).toHaveCount(0);
      await expect(
        next.getByText("阅读", { exact: true }).first(),
      ).toBeVisible();
      const upgraded = await snapshot(next);
      expect(upgraded).toMatchObject({ version: 30, rows });
      await next.reload();
      await expect(
        next.getByText("阅读", { exact: true }).first(),
      ).toBeVisible();
      expect(await snapshot(next)).toEqual(upgraded);
    },
  );
test("abort after DDL preserves original schema and rows, then retry", async ({
  page,
  context,
}) => {
  const rows = await fixture(page, 10);
  const before = await snapshot(page);
  await page.close();
  const next = await context.newPage();
  await next.addInitScript(() => {
    const create = IDBDatabase.prototype.createObjectStore;
    IDBDatabase.prototype.createObjectStore = function (...args) {
      const store = create.apply(this, args);
      if (store.name === "events" && !sessionStorage.failed) {
        sessionStorage.failed = "1";
        store.transaction.abort();
      }
      return store;
    };
  });
  await next.goto("/");
  await expect(next.getByText(/无法打开或升级/)).toBeVisible();
  expect(await snapshot(next)).toEqual(before);
  await next.getByText("刷新重试").click();
  await expect.poll(() => snapshot(next)).toMatchObject({ version: 30, rows });
});
