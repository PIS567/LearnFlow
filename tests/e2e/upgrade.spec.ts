import { readFile } from "node:fs/promises";
import { validateBackup, backupTables } from "@learnflow/schemas";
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
      const base = {
        workspaceId,
        projectId: p.id,
        createdAt,
        deletedAt: null,
        version: "9007199254740993",
      };
      const entity = () => ({
        ...base,
        id: crypto.randomUUID(),
        updatedAt: createdAt,
      });
      const node = {
        ...entity(),
        parentId: null,
        title: "章节",
        nodeType: "TASK",
        status: "TODO",
        description: null,
        sortOrder: 1,
        estimatedMinutes: null,
        weight: "1.001",
        completionCriteria: {},
        dueAt: null,
        completedAt: null,
      };
      if (version >= 40)
        Object.assign(node, {
          executionMode: "ONCE",
          leafMode: "MANUAL",
          completionMode: "MANUAL",
          priority: 0,
          archivedAt: null,
          legacyCompletedAt: null,
        });
      const metric = {
        ...entity(),
        name: "阅读",
        unit: "页",
        metricType: "COUNT",
        aggregation: "SUM",
        metricRole: "COMPLETION",
        inputMode: "MANUAL",
        isPrimary: true,
        displayConfig: {},
        targetValue: "999999999999.9901",
      };
      const event = {
        ...base,
        id: crypto.randomUUID(),
        metricId: metric.id,
        value: "999999999999.9901",
        operation: "ADD",
        occurredAt: createdAt,
        note: null,
        sourceKey: null,
      };
      const end = "2024-03-01T00:00:00.012Z";
      const session = {
        ...entity(),
        nodeId: node.id,
        startedAt: createdAt,
        endedAt: end,
        pausedAt: null,
        durationSeconds: 1,
        pausedSeconds: 0,
        plannedSeconds: null,
        timerMode: "STOPWATCH",
        phase: "FOCUS",
        status: "COMPLETED",
        intervals: [{ start: createdAt, end }],
        note: null,
      };
      const log = {
        ...entity(),
        nodeId: node.id,
        sessionId: session.id,
        logDate: "2024-02-29",
        content: "已读",
        learnedContent: null,
        blockers: null,
        nextStep: null,
        deletedAt: end,
      };
      const row = <T extends { id: string }>(data: T) => ({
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
      if (version >= 20)
        Object.assign(rows, {
          nodes: row(node),
          events: row(event),
          metrics: row(metric),
          sessions: row(session),
          logs: { ...row(log), live: 0 },
        });
      if (version >= 60) {
        const a = {
          ...entity(),
          source: "TIMER",
          sourceSessionId: session.id,
          logDate: "2024-02-29",
          startedAt: createdAt,
          endedAt: end,
          durationSeconds: 1,
          content: "专注学习",
          memo: "",
          eventId: null,
        };
        Object.assign(rows, {
          activities: row(a),
          allocations: row({
            ...entity(),
            activityId: a.id,
            taskId: node.id,
            allocatedDurationSeconds: 1,
          }),
        });
      }
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("learnflow-local", version);
        req.onupgradeneeded = () => {
          for (const name of [
            "installation",
            "categories",
            "projects",
            ...(version >= 70 ? ["reviews"] : []),
            ...(version >= 60 ? ["activities", "allocations"] : []),
            ...(version >= 50 ? ["dependencies", "batches"] : []),
            ...(version >= 40 ? ["occurrences"] : []),
            ...(version >= 20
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
            if (
              version >= 30 &&
              [
                "nodes",
                "events",
                "metrics",
                "sessions",
                "logs",
                "occurrences",
                "dependencies",
              ].includes(name)
            )
              store.createIndex("[workspaceId+data.projectId]", [
                "workspaceId",
                "data.projectId",
              ]);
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
for (const version of [10, 20, 30, 40, 50, 60, 70])
  test(
    "blocked upgrade and reopen from " + version,
    async ({ page, context }) => {
      const rows = await fixture(page, version);
      const next = await context.newPage();
      await next.goto("/projects");
      await expect(next.getByText(/升级正在等待/)).toBeVisible();
      await page.close();
      await expect(next.getByText(/升级正在等待/)).toHaveCount(0, {
        timeout: 15000,
      });
      await expect(
        next.getByText("阅读", { exact: true }).first(),
      ).toBeVisible();
      await expect(next.locator("html")).toHaveAttribute(
        "data-skin",
        "glass-light",
      );
      const upgraded = await snapshot(next);
      expect(upgraded).toMatchObject({ version: 120, rows });
      await next.reload();
      await expect(
        next.getByText("阅读", { exact: true }).first(),
      ).toBeVisible();
      expect(await snapshot(next)).toEqual(upgraded);
    },
  );
for (const from of [10, 20, 30, 40, 50, 60, 70])
  test(
    "abort after DDL preserves original schema and rows, then retry from " +
      from,
    async ({ page, context }) => {
      const rows = await fixture(page, from);
      const before = await snapshot(page);
      await page.close();
      const next = await context.newPage();
      await next.addInitScript((from) => {
        const create = IDBDatabase.prototype.createObjectStore;
        IDBDatabase.prototype.createObjectStore = function (...args) {
          const store = create.apply(this, args);
          if (
            store.name ===
              {
                10: "events",
                20: "occurrences",
                30: "occurrences",
                40: "dependencies",
                50: "activities",
                60: "reviews",
                70: "goalHistory",
              }[from] &&
            !sessionStorage.failed
          ) {
            sessionStorage.failed = "1";
            store.transaction.abort();
          }
          return store;
        };
      }, from);
      await next.goto("/");
      await expect(next.getByText(/无法打开或升级/)).toBeVisible();
      expect(await snapshot(next)).toEqual(before);
      await next.getByText("刷新重试").click();
      await expect
        .poll(() => snapshot(next))
        .toMatchObject({ version: 120, rows });
    },
  );
async function download(page: Page) {
  const file = page.waitForEvent("download");
  await page.getByText("导出 JSON 备份").click();
  return readFile(await (await file).path(), "utf8");
}
function upload(page: Page, text: string) {
  return page.getByLabel("选择 JSON 备份").setInputFiles({
    name: "restore.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}
test("upgrade, export and restore into an isolated profile with rollback and replay", async ({
  page,
  browser,
}) => {
  await fixture(page, 20);
  await page.goto("/projects");
  await page.getByRole("button", { name: "数据管理" }).click();
  const text = await download(page);
  const source = validateBackup(JSON.parse(text));
  expect(source.data.events[0].version).toBe("9007199254740993");
  expect(source.data.events[0].value).toBe("999999999999.9901");
  expect(source.data.logs[0].deletedAt).toBeTruthy();
  expect(text).not.toContain("deviceId");
  const dest = await browser.newPage({ viewport: { width: 320, height: 720 } });
  await dest.goto("/projects");
  const open = dest.getByRole("button", { name: "数据管理" });
  await open.click();
  const before = validateBackup(JSON.parse(await download(dest)));
  expect(before.workspaceId).not.toBe(source.workspaceId);
  for (const [bad, reason] of [
    [text.slice(0, -4), "JSON"],
    [text.replace('"formatVersion":7', '"formatVersion":99'), "formatVersion"],
    [
      text.replace(
        '"metricId":"' + source.data.metrics[0].id + '"',
        '"metricId":"' + source.data.nodes[0].id + '"',
      ),
      "events.0.metricId",
    ],
    [text.replace(source.workspaceId, before.workspaceId), "workspaceId"],
  ]) {
    await upload(dest, bad);
    await expect(dest.getByRole("dialog").getByRole("alert")).toContainText(
      reason,
    );
  }
  await upload(dest, text);
  await dest.getByText("取消", { exact: true }).click();
  expect(validateBackup(JSON.parse(await download(dest))).data).toEqual(
    before.data,
  );
  await upload(dest, text);
  await dest.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === "logs") {
        IDBObjectStore.prototype.add = add;
        throw new DOMException("quota", "QuotaExceededError");
      }
      return add.apply(this, args);
    };
  });
  const confirm = dest.getByText("确认恢复");
  await confirm.click();
  await expect(dest.getByText(/操作失败/)).toBeVisible();
  await dest.getByText("取消", { exact: true }).click();
  expect(validateBackup(JSON.parse(await download(dest))).data).toEqual(
    before.data,
  );
  await upload(dest, text);
  await confirm.click();
  await dest.getByText("刷新查看").click();
  await expect(
    dest.getByRole("link", { name: "阅读", exact: true }),
  ).toBeVisible();
  await open.click();
  const after = validateBackup(JSON.parse(await download(dest)));
  for (const key of backupTables)
    for (const row of source.data[key]) row.workspaceId = before.workspaceId;
  expect(after.data).toEqual(source.data);
  expect(after.counts).toEqual(source.counts);
  await upload(dest, text);
  await expect(dest.getByText(/无需重复恢复/)).toBeVisible();
  await dest.getByText("取消", { exact: true }).click();
  await upload(dest, text.replace('"title":"阅读"', '"title":"冲突"'));
  await expect(dest.getByText(/无法覆盖/)).toBeVisible();
  expect(validateBackup(JSON.parse(await download(dest))).data).toEqual(
    after.data,
  );
  await dest.close();
});
