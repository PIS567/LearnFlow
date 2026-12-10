import { beforeEach, expect, it, vi } from "vitest";
import { CategoryService, ProjectService } from "@learnflow/core";
import {
  entityIdSchema,
  workspaceIdSchema,
  utcInstantSchema,
} from "@learnflow/schemas";
import type {
  CategoryInput,
  LearningCategory,
  PersonalWorkspace,
} from "@learnflow/shared-types";
import { MemoryProjectStorage, type ProjectStorage } from "@learnflow/storage";

const id = () => entityIdSchema.parse(crypto.randomUUID());
const identity: PersonalWorkspace = {
  userId: id(),
  deviceId: id(),
  workspaceId: workspaceIdSchema.parse(crypto.randomUUID()),
};
const now = () => utcInstantSchema.parse("2026-12-10T12:00:00.000Z");
const preset: CategoryInput = {
  name: "练琴",
  icon: "music",
  color: "#504386",
  template: {
    version: 1,
    metric: { kind: "DURATION", name: "演奏时长", unit: "分钟" },
    tasks: ["音阶"],
  },
};
let db: MemoryProjectStorage,
  projects: ProjectService,
  categories: CategoryService,
  category: LearningCategory;
beforeEach(async () => {
  db = new MemoryProjectStorage();
  categories = new CategoryService(db, identity.workspaceId, {
    newId: id,
    now,
  });
  category = await categories.create(id(), preset);
  projects = new ProjectService(db, identity, now);
});
const create = () =>
  projects.create(id(), {
    title: " 古琴 ",
    categoryId: category.id,
    startDate: "2026-12-10",
    targetDate: "2026-12-20",
    tags: ["弦乐"],
    attributes: { level: 2 },
  });

it("creates from the chosen local category and edits only supplied fields", async () => {
  const p = await create();
  expect(p).toMatchObject({
    title: "古琴",
    createdBy: identity.userId,
    workspaceId: identity.workspaceId,
    status: "ACTIVE",
    version: 1n,
    settings: { template: preset.template, attributesV1: { level: 2 } },
  });
  const alternate = await categories.create(id(), {
    ...preset,
    name: "指法",
    template: { ...preset.template, tasks: [] },
  });
  await categories.update(category.id, 1n, {
    ...preset,
    template: { ...preset.template, tasks: ["新任务"] },
  });
  const updated = await projects.edit(p.id, 1n, {
    categoryId: alternate.id,
    description: "第一节",
    goal: "完成指法",
    priority: 3,
    tags: ["练习"],
    status: "PAUSED",
  });
  expect(updated).toEqual({
    ...p,
    categoryId: alternate.id,
    description: "第一节",
    goal: "完成指法",
    priority: 3,
    tags: ["练习"],
    status: "PAUSED",
    version: 2n,
  });
  expect(await projects.get(p.id)).toEqual(updated);
  expect(
    await projects.edit(p.id, 2n, {
      attributes: { level: 3 },
      targetDate: null,
    }),
  ).toMatchObject({
    settings: { template: preset.template, attributesV1: { level: 3 } },
    targetDate: null,
  });
});
it("reports the offending field and validates the merged date range atomically", async () => {
  await expect(
    projects.create(id(), { categoryId: category.id, title: "  " }),
  ).rejects.toMatchObject({ issues: [{ path: ["title"] }] });
  await expect(
    projects.create(id(), {
      categoryId: category.id,
      title: "x",
      startDate: "2026-03-01",
      targetDate: "2026-02-28",
    }),
  ).rejects.toMatchObject({ issues: [{ path: ["targetDate"] }] });
  const p = await create();
  await expect(
    projects.edit(p.id, 1n, { targetDate: "2026-12-09" }),
  ).rejects.toMatchObject({ issues: [{ path: ["targetDate"] }] });
  expect(await projects.list()).toEqual([p]);
});
it.each(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"] as const)(
  "restores %s and keeps the project and its history",
  async (status) => {
    const p = await projects.create(id(), {
      categoryId: category.id,
      title: "练习",
      status,
    });
    const archived = await projects.archive(p.id, 1n);
    expect(await projects.list()).toEqual([]);
    expect(await projects.list(status)).toEqual([]);
    expect(await projects.list("ARCHIVED")).toEqual([archived]);
    expect(
      await projects.readContents(p.id, (parent) => parent.settings.template),
    ).toEqual(preset.template);
    await expect(projects.edit(p.id, 2n, { status: "ACTIVE" })).rejects.toThrow(
      "archived",
    );
    expect(await projects.restore(p.id, 2n)).toEqual({ ...p, version: 3n });
  },
);
it("requires an explicit restoration state for legacy archived records and preserves unknown settings", async () => {
  const p = await create();
  await db.transaction(identity.workspaceId, (tx) =>
    tx.projects.put(
      { ...p, status: "ARCHIVED", settings: { legacy: ["kept"] }, version: 2n },
      1n,
    ),
  );
  await expect(projects.restore(p.id, 2n)).rejects.toThrow(
    "restore-status-required",
  );
  expect(await projects.restore(p.id, 2n, "PAUSED")).toMatchObject({
    status: "PAUSED",
    settings: { legacy: ["kept"] },
  });
});
it("cancels without writing, then tombstones once and hides project-scoped descendants", async () => {
  const p = await create();
  expect(await projects.remove(p.id, 1n, false)).toBe("cancelled");
  expect(await projects.get(p.id)).toEqual(p);
  const history = [{ projectId: p.id, seconds: 30 }];
  const read = vi.fn((parent: typeof p) =>
    history.filter((row) => row.projectId === parent.id),
  );
  expect(await projects.readContents(p.id, read)).toEqual(history);
  expect(await projects.remove(p.id, 1n, true)).toBe("deleted");
  expect(await projects.remove(p.id, 1n, true)).toBe("absent");
  expect(await projects.get(p.id)).toBeUndefined();
  expect(await projects.list()).toEqual([]);
  expect(await projects.readContents(p.id, read)).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
  await expect(
    projects.create(p.id, { title: "重放", categoryId: category.id }),
  ).rejects.toThrow("conflict");
});
it("rejects foreign categories, hides other spaces, and rejects stale mutations", async () => {
  const p = await create();
  const other = {
    ...identity,
    workspaceId: workspaceIdSchema.parse(crypto.randomUUID()),
  };
  const foreignProjects = new ProjectService(db, other, now);
  const foreignCategory = await new CategoryService(db, other.workspaceId, {
    newId: id,
    now,
  }).create(id(), preset);
  await expect(
    projects.create(id(), { title: "x", categoryId: foreignCategory.id }),
  ).rejects.toMatchObject({ field: "categoryId" });
  await expect(
    projects.edit(p.id, 1n, { categoryId: foreignCategory.id }),
  ).rejects.toThrow("missing-category");
  expect(await foreignProjects.get(p.id)).toBeUndefined();
  expect(await foreignProjects.remove(p.id, 1n, true)).toBe("absent");
  const results = await Promise.allSettled([
    projects.edit(p.id, 1n, { title: "新标题" }),
    projects.archive(p.id, 1n),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  await expect(projects.remove(p.id, 1n, true)).rejects.toThrow("conflict");
  expect((await projects.get(p.id))?.version).toBe(2n);
});
it("rolls back a failed lifecycle transaction and permits retry with the original revision", async () => {
  const p = await create();
  const failing: ProjectStorage = {
    transaction: (space, work) =>
      db.transaction(space, async (tx) => {
        await work(tx);
        throw new Error("commit failed");
      }),
  };
  await expect(
    new ProjectService(failing, identity, now).archive(p.id, 1n),
  ).rejects.toThrow("commit failed");
  expect(await projects.get(p.id)).toEqual(p);
  expect((await projects.archive(p.id, 1n)).version).toBe(2n);
});
