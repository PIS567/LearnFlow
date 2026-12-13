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
    metrics: [],
    events: [],
    sessions: [],
    logs: [],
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
      sortOrder: 0,
      estimatedMinutes: null,
      weight: "1",
      completionCriteria: {},
      dueAt: null,
      completedAt: null,
    });
    backup.counts.nodes++;
    if (i < 5) expect(validateBackup(backup).data.nodes).toHaveLength(i + 1);
  }
  expect(() => validateBackup(backup)).toThrow("nodes.5.parentId");
  nodes[0].parentId = nodes[1].id;
  expect(() => validateBackup(backup)).toThrow("nodes.0.parentId");
});
