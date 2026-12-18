import { it, expect } from "vitest";
import { BackupService, seedCategories } from "@learnflow/core";
import { MemoryProjectStorage } from "@learnflow/storage";
import {
  encodeCategory,
  encodeProject,
  entityIdSchema,
  validateBackup,
  type Backup,
} from "@learnflow/schemas";
import { project, space } from "../contracts/project-storage";
const now = () => project.createdAt;
const newId = () => entityIdSchema.parse(crypto.randomUUID());
async function setup() {
  const memory = new MemoryProjectStorage();
  const categories = await memory.transaction(space, async (tx) => {
    await seedCategories(tx, space, { now, newId });
    return (await tx.categories.list()).map(encodeCategory);
  });
  const data: Backup["data"] = {
    categories,
    projects: [],
    nodes: [],
    occurrences: [],
    reviews: [],
    activities: [],
    allocations: [],
    dependencies: [],
    batches: [],
    metrics: [],
    events: [],
    sessions: [],
    logs: [],
    goals: [],
    goalProjects: [],
    goalHistory: [],
    recurrenceRules: [],
    recurringExecutions: [],
    budgetTemplates: [],
    budgetOverrides: [],
    planItems: [],
    reflections: [],
  };
  const service = new BackupService(
    {
      snapshot: async () => structuredClone(data),
      restore: async (_, prepare) => {
        const next = prepare(data);
        if (next) Object.assign(data, next);
      },
    },
    space,
    now,
  );
  const row = encodeProject({
    ...project,
    categoryId: categories[0].id,
    version: 9223372036854775807n,
  });
  const backup = validateBackup(JSON.parse(await service.exportJson()));
  backup.data.projects.push(row);
  backup.counts.projects++;
  return { data, service, backup, row };
}
it("rechecks the target at confirmation, including concurrent tombstones", async () => {
  const { data, service, backup, row } = await setup();
  const plan = await service.preview(JSON.stringify(backup));
  const tombstone = { ...row, id: newId(), deletedAt: now() };
  data.projects.push(tombstone);
  await expect(plan.confirm()).rejects.toThrow("无法覆盖");
  expect(data.projects).toEqual([tombstone]);
});
it("rejects invalid counts, duplicate IDs, lossy revisions and invalid dates before restore", async () => {
  const { backup, row } = await setup();
  const data = backup.data;
  expect(validateBackup(backup).data.projects[0].version).toBe(
    "9223372036854775807",
  );
  for (const patch of [
    { version: 42 },
    { version: "9223372036854775808" },
    { startDate: "2025-02-29" },
    { createdAt: "2026-01-01" },
    { id: data.categories[0].id },
  ]) {
    expect(() =>
      validateBackup({
        ...backup,
        data: { ...data, projects: [{ ...row, ...patch }] },
      }),
    ).toThrow("projects.0");
  }
  data.projects.pop();
  expect(() => validateBackup(backup)).toThrow("counts.projects");
});
it("checks the entire ancestor path for cycles and excessive depth", async () => {
  const { backup, row } = await setup();
  const nodes = backup.data.nodes;
  for (let i = 0; i < 6; i++) {
    nodes.push({
      id: newId(),
      workspaceId: space,
      version: "1",
      createdAt: now(),
      updatedAt: now(),
      deletedAt: null,
      projectId: row.id,
      parentId: nodes.at(-1)?.id ?? null,
      nodeType: "TASK",
      title: "任务",
      description: null,
      status: "TODO",
      executionMode: "ONCE",
      leafMode: "MANUAL",
      completionMode: "MANUAL",
      priority: 0,
      archivedAt: null,
      legacyCompletedAt: null,
      sortOrder: 0,
      estimatedMinutes: null,
      weight: "1",
      completionCriteria: {},
      dueAt: null,
      completedAt: null,
    });
    if (i > 0) nodes[i - 1].completionMode = "PARENT_CONFIRMATION";
    backup.counts.nodes++;
    if (i < 5) expect(validateBackup(backup).data.nodes).toHaveLength(i + 1);
  }
  expect(() => validateBackup(backup)).toThrow("nodes.5.parentId");
  nodes[0].parentId = nodes[1].id;
  expect(() => validateBackup(backup)).toThrow("nodes.0.parentId");
});

it("imports strict v1 rows, preserves unknown historical status and exports a replayable current backup", async () => {
  const { backup, service, row } = await setup();
  const parent = {
    id: newId(),
    workspaceId: space,
    projectId: row.id,
    version: "1",
    createdAt: now(),
    updatedAt: now(),
    deletedAt: null,
    parentId: null,
    nodeType: "STAGE",
    title: "旧阶段",
    description: null,
    status: "DONE",
    completedAt: now(),
    estimatedMinutes: null,
    weight: "1.001",
    sortOrder: 0,
    dueAt: null,
    completionCriteria: { custom: "原标准" },
  };
  const child = {
    ...parent,
    id: newId(),
    parentId: parent.id,
    status: "TODO",
    completedAt: null,
  };
  const old = {
    ...backup,
    formatVersion: 1,
    counts: { ...backup.counts, nodes: 2 },
    data: { ...backup.data, nodes: [parent, child] },
  };
  for (const key of [
    "reviews",
    "dependencies",
    "batches",
    "activities",
    "allocations",
    "goals",
    "goalProjects",
    "goalHistory",
    "recurrenceRules",
    "recurringExecutions",
    "budgetTemplates",
    "budgetOverrides",
    "planItems",
    "reflections",
  ]) {
    Reflect.deleteProperty(old.counts, key);
    Reflect.deleteProperty(old.data, key);
  }
  Reflect.deleteProperty(old.counts, "occurrences");
  Reflect.deleteProperty(old.data, "occurrences");
  const allDone = validateBackup({
    ...old,
    data: {
      ...old.data,
      nodes: [parent, { ...child, status: "DONE", completedAt: now() }],
    },
  });
  expect(allDone.data.nodes[0]).toMatchObject({
    status: "AWAITING_CONFIRMATION",
    completedAt: null,
    legacyCompletedAt: now(),
  });
  const plan = await service.preview(JSON.stringify(old));
  expect(plan.counts.occurrences).toBe(0);
  await plan.confirm();
  const normalized = validateBackup(JSON.parse(await service.exportJson()));
  expect(normalized.formatVersion).toBe(7);
  expect(normalized.data.nodes.find((t) => t.id === parent.id)).toMatchObject({
    legacyCompletedAt: now(),
    completedAt: null,
    status: "IN_PROGRESS",
    completionMode: "PARENT_CONFIRMATION",
    weight: "1.001",
    completionCriteria: parent.completionCriteria,
  });
  expect((await service.preview(JSON.stringify(old))).duplicate).toBe(true);
  expect(() =>
    validateBackup({
      ...old,
      data: { ...old.data, nodes: [{ ...parent, priority: 2 }, child] },
    }),
  ).toThrow("旧版字段");
  const nodes = normalized.data.nodes;
  const task = nodes.find((t) => t.id === parent.id)!;
  task.executionMode = "RECURRING";
  task.status = "TODO";
  expect(() => validateBackup(normalized)).toThrow("叶子");
  task.executionMode = "ONCE";
  task.status = "AWAITING_CONFIRMATION";
  expect(() => validateBackup(normalized)).toThrow("父任务状态");
});
it("validates execution history and restores stable IDs with multiple completion rounds", async () => {
  const { backup, row, service } = await setup();
  const task = {
    id: newId(),
    workspaceId: space,
    projectId: row.id,
    version: "5",
    createdAt: now(),
    updatedAt: now(),
    deletedAt: null,
    parentId: null,
    nodeType: "TASK",
    title: "练习",
    description: null,
    status: "DONE",
    completedAt: now(),
    estimatedMinutes: null,
    weight: "1",
    sortOrder: 0,
    dueAt: null,
    completionCriteria: {},
    priority: 1,
    legacyCompletedAt: null,
    archivedAt: null,
    completionMode: "MANUAL",
    leafMode: "MANUAL",
    executionMode: "ONCE",
  } as const;
  const round = {
    completedAt: now(),
    previous: "TODO",
    mode: "MANUAL",
  } as const;
  const occurrence = {
    id: newId(),
    workspaceId: space,
    projectId: row.id,
    taskId: task.id,
    version: "3",
    createdAt: now(),
    updatedAt: now(),
    deletedAt: null,
    ruleVersion: null,
    periodStart: null,
    history: [
      { ...round, reopenedAt: now() },
      { ...round, reopenedAt: null },
    ],
  };
  backup.data.nodes.push(task);
  backup.data.occurrences.push(occurrence);
  backup.counts.occurrences = backup.counts.nodes = 1;
  await (await service.preview(JSON.stringify(backup))).confirm();
  expect(
    validateBackup(JSON.parse(await service.exportJson())).data.occurrences,
  ).toEqual([occurrence]);
  occurrence.taskId = newId();
  expect(() => validateBackup(backup)).toThrow("occurrences.0.taskId");
  occurrence.taskId = task.id;
  occurrence.history[0].reopenedAt = null;
  expect(() => validateBackup(backup)).toThrow("occurrences.0");
});

it("upgrades a frozen v2 envelope without deriving edges from parents", async () => {
  const { backup } = await setup();
  const keys = [
    "categories",
    "projects",
    "nodes",
    "occurrences",
    "metrics",
    "events",
    "sessions",
    "logs",
  ] as const;
  const old = {
    ...backup,
    formatVersion: 2,
    data: Object.fromEntries(keys.map((k) => [k, backup.data[k]])),
    counts: Object.fromEntries(keys.map((k) => [k, backup.counts[k]])),
  };
  expect(validateBackup(old).data.dependencies).toEqual([]);
  expect(() =>
    validateBackup({ ...old, counts: { ...old.counts, dependencies: 0 } }),
  ).toThrow();
});

it("reads v3 including empty dependency and receipt collections", async () => {
  const { backup } = await setup();
  const keys = [
    "categories",
    "projects",
    "nodes",
    "occurrences",
    "metrics",
    "events",
    "sessions",
    "logs",
    "dependencies",
    "batches",
  ] as const;
  expect(
    validateBackup({
      ...backup,
      formatVersion: 3,
      data: Object.fromEntries(keys.map((k) => [k, backup.data[k]])),
      counts: Object.fromEntries(keys.map((k) => [k, backup.counts[k]])),
    }).data.events,
  ).toEqual([]);
});

it("converts v4 records without manufacturing activities", async () => {
  const { backup } = await setup();
  const keys = [
    "categories",
    "projects",
    "nodes",
    "occurrences",
    "metrics",
    "events",
    "sessions",
    "logs",
    "dependencies",
    "batches",
  ] as const;
  const old = {
    ...backup,
    formatVersion: 4,
    data: Object.fromEntries(keys.map((k) => [k, backup.data[k]])),
    counts: Object.fromEntries(keys.map((k) => [k, backup.counts[k]])),
  };
  expect(validateBackup(old).data.activities).toEqual([]);
});

it("retains v5 records without inferring mastery", async () => {
  const { backup } = await setup();
  const keys = [
    "categories",
    "projects",
    "nodes",
    "occurrences",
    "metrics",
    "events",
    "sessions",
    "logs",
    "dependencies",
    "batches",
    "activities",
    "allocations",
  ] as const;
  const old = {
    ...backup,
    formatVersion: 5,
    data: Object.fromEntries(keys.map((k) => [k, backup.data[k]])),
    counts: Object.fromEntries(keys.map((k) => [k, backup.counts[k]])),
  };
  expect(validateBackup(old).data.reviews).toEqual([]);
});

it("reads the V0.1 v6 envelope and initializes only the new collections", async () => {
  const { backup } = await setup();
  const keys = [
    "categories",
    "projects",
    "nodes",
    "occurrences",
    "metrics",
    "events",
    "sessions",
    "logs",
    "dependencies",
    "batches",
    "activities",
    "allocations",
    "reviews",
  ] as const;
  const data = Object.fromEntries(keys.map((key) => [key, backup.data[key]]));
  const counts = Object.fromEntries(
    keys.map((key) => [key, backup.counts[key]]),
  );
  const migrated = validateBackup({
    ...backup,
    formatVersion: 6,
    data,
    counts,
  });
  expect(migrated.data).toMatchObject({
    ...data,
    goals: [],
    planItems: [],
    reflections: [],
  });
  expect(migrated.counts.projects).toBe(1);
});
