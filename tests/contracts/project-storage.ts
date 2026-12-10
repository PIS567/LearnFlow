import {
  businessDateSchema,
  decimalValueSchema,
  entityIdSchema,
  utcInstantSchema,
  workspaceIdSchema,
} from "@learnflow/schemas";
import type { LearningProject } from "@learnflow/shared-types";
import type { ProjectStorage } from "@learnflow/storage";

export const space = workspaceIdSchema.parse(
  "00000000-0000-4000-8000-000000000001",
);
const other = workspaceIdSchema.parse("00000000-0000-4000-8000-000000000002");
const id = entityIdSchema.parse("00000000-0000-4000-8000-000000000003");
const timestamp = utcInstantSchema.parse("2024-02-29T23:59:59.012Z");
export const project: LearningProject = {
  id,
  workspaceId: space,
  version: 1n,
  createdAt: timestamp,
  updatedAt: timestamp,
  deletedAt: null,
  categoryId: entityIdSchema.parse("00000000-0000-4000-8000-000000000004"),
  createdBy: entityIdSchema.parse("00000000-0000-4000-8000-000000000005"),
  title: "阅读",
  description: null,
  goal: null,
  status: "ACTIVE",
  priority: 0,
  startDate: businessDateSchema.parse("2024-03-01"),
  targetDate: null,
  tags: ["学习"],
  settings: { target: decimalValueSchema.parse("999999999999.9901") },
};
function check(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(reason);
}
async function rejects(work: Promise<unknown>, code: string) {
  try {
    await work;
  } catch (error) {
    check(
      error instanceof Error && error.message === code,
      "Unexpected failure: " + String(error),
    );
    return;
  }
  throw new Error("Expected failure: " + code);
}
export const projectStorageCases = {
  async roundTrip(storage: ProjectStorage) {
    await storage.transaction(space, (tx) => tx.projects.put(project, null));
    const stored = await storage.transaction(space, (tx) =>
      tx.projects.get(id),
    );
    check(
      stored?.settings.target === project.settings.target &&
        stored.version === 1n,
      "Precision lost",
    );
    check(
      stored.createdAt === timestamp && stored.startDate === "2024-03-01",
      "Time mismatch",
    );
    stored.tags.push("副本");
    check(
      (await storage.transaction(space, (tx) => tx.projects.list()))[0].tags
        .length === 1,
      "Aliased row",
    );
  },
  async isolation(storage: ProjectStorage) {
    await storage.transaction(space, (tx) => tx.projects.put(project, null));
    await storage.transaction(other, async (tx) => {
      check(
        (await tx.projects.list()).length === 0 &&
          (await tx.projects.get(id)) === undefined,
        "Cross-space read",
      );
    });
    await rejects(
      storage.transaction(other, (tx) => tx.projects.put(project, null)),
      "wrong-space",
    );
    await rejects(
      storage.transaction(other, (tx) =>
        tx.projects.put({ ...project, workspaceId: other }, null),
      ),
      "wrong-space",
    );
  },
  async rollback(storage: ProjectStorage) {
    await rejects(
      storage.transaction(space, async (tx) => {
        await tx.projects.put(project, null);
        throw new Error("rollback");
      }),
      "rollback",
    );
    check(
      (await storage.transaction(space, (tx) => tx.projects.get(id))) ===
        undefined,
      "Partial commit",
    );
    await storage.transaction(space, (tx) => tx.projects.put(project, null));
  },
  async concurrencyAndTombstone(storage: ProjectStorage) {
    await storage.transaction(space, (tx) => tx.projects.put(project, null));
    const write = () =>
      storage.transaction(space, (tx) =>
        tx.projects.put({ ...project, version: 2n, deletedAt: timestamp }, 1n),
      );
    const writes = await Promise.allSettled([write(), write()]);
    check(
      writes.filter((r) => r.status === "fulfilled").length === 1,
      "Lost update",
    );
    check(
      (await storage.transaction(space, (tx) => tx.projects.list())).length ===
        0,
      "Visible tombstone",
    );
    check(
      (await storage.transaction(space, (tx) => tx.projects.get(id))) ===
        undefined,
      "Visible tombstone by ID",
    );
    await rejects(
      storage.transaction(space, (tx) => tx.projects.put(project, null)),
      "conflict",
    );
  },
  async parallelWritesInOneTransaction(storage: ProjectStorage) {
    await rejects(
      storage.transaction(space, async (tx) => {
        await Promise.all([
          tx.projects.put(project, null),
          tx.projects.put(project, null),
        ]);
      }),
      "conflict",
    );
    check(
      (await storage.transaction(space, (tx) => tx.projects.list())).length ===
        0,
      "Partial insert after duplicate UUID",
    );
  },
};
