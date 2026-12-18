import {
  legacyActivities,
  backupTables,
  type Backup,
} from "@learnflow/schemas";
import type { BackupStorage } from "./index";
import Dexie, { type Table, type Transaction } from "dexie";
import {
  legacyNode,
  upgradeTasks,
  entityIdSchema,
  utcInstantSchema,
  workspaceIdSchema,
} from "@learnflow/schemas";
import type {
  EntityId,
  PersonalWorkspace,
  UtcInstant,
  WorkspaceId,
} from "@learnflow/shared-types";
import { createRepositories, StorageError } from "./repository";
import type {
  ProjectRow,
  CategoryRow,
  ProjectStorage,
  ProjectTransaction,
  RowAccess,
  StoredRow,
  TaskRow,
  RecordRow,
  OccurrenceRow,
  TreeRows,
} from "./repository";

interface Installation extends PersonalWorkspace {
  slot: "local";
  defaultGeneration?: 1;
  createdAt: UtcInstant;
}
function indexedRows<Row extends StoredRow>(
  table: Table<Row, EntityId>,
): RowAccess<Row> {
  return {
    find: (id) => table.get(id),
    live: (space) =>
      table.where("[workspaceId+live]").equals([space, 1]).toArray(),
    async save(row) {
      try {
        await table.put(row);
      } catch (error) {
        if (error instanceof Dexie.ConstraintError)
          throw new StorageError("conflict");
        throw error;
      }
    },
  };
}
function treeRows<R extends TaskRow | OccurrenceRow>(
  table: Table<R, EntityId>,
): TreeRows<R> {
  return {
    ...indexedRows(table),
    inProject: (space, id) =>
      table.where("[workspaceId+data.projectId]").equals([space, id]).toArray(),
  };
}
function repositories(tx: Transaction, space: WorkspaceId) {
  return createRepositories(
    space,
    indexedRows<ProjectRow>(tx.table("projects")),
    indexedRows<CategoryRow>(tx.table("categories")),
    treeRows<TaskRow>(tx.table("nodes")),
    treeRows<OccurrenceRow>(tx.table("occurrences")),
    (key) => {
      const table = tx.table<RecordRow, EntityId>(key);
      return {
        ...indexedRows(table),
        includingDeleted: () =>
          table
            .where("[workspaceId+live]")
            .anyOf([
              [space, 1],
              [space, 0],
            ])
            .toArray(),
      };
    },
  );
}
export class DexieStorage implements ProjectStorage, BackupStorage {
  private readonly db: Dexie;
  constructor(
    name = "learnflow-local",
    notify: (
      state: "blocked" | "failed" | "outdated" | "ready",
    ) => void = () => {},
  ) {
    this.db = new Dexie(name);
    this.notify = notify;
    this.db.on("blocked", () => notify("blocked"));
    this.db.on("versionchange", () => {
      this.db.close();
      notify("outdated");
    });
    this.db.version(1).stores({
      installation: "slot",
      projects: "id,[workspaceId+live]",
      categories: "id,[workspaceId+live],&[workspaceId+slug]",
    });
    const entities = ["nodes", "metrics", "events", "sessions", "logs"];
    this.db
      .version(2)
      .stores(
        Object.fromEntries(
          entities.map((name) => [name, "id,[workspaceId+live]"]),
        ),
      );
    this.db
      .version(3)
      .stores(
        Object.fromEntries(
          entities.map((name) => [
            name,
            "id,[workspaceId+live],[workspaceId+data.projectId]",
          ]),
        ),
      );
    this.db
      .version(4)
      .stores({
        occurrences: "id,[workspaceId+live],[workspaceId+data.projectId]",
      })
      .upgrade(async (tx) => {
        const table = tx.table("nodes");
        const rows = await table.toArray();
        const tasks = upgradeTasks(rows.map((r) => legacyNode.parse(r.data)));
        await table.bulkPut(rows.map((r, i) => ({ ...r, data: tasks[i] })));
      });
    this.db.version(5).stores({
      dependencies: "id,[workspaceId+live],[workspaceId+data.projectId]",
      batches: "id,[workspaceId+live]",
    });
    this.db
      .version(6)
      .stores({
        activities: "id,[workspaceId+live]",
        allocations: "id,[workspaceId+live]",
      })
      .upgrade(async (tx) => {
        const converted = legacyActivities(
          (await tx.table("sessions").toArray()).map((r) => r.data),
        );
        for (const [key, records] of Object.entries(converted))
          await tx.table(key).bulkAdd(
            records.map((data) => ({
              id: data.id,
              workspaceId: data.workspaceId,
              live: 1,
              data,
            })),
          );
      });
    this.db.version(7).stores({ reviews: "id,[workspaceId+live]" });
    this.db.version(8).stores({
      goals: "id,[workspaceId+live],[workspaceId+data.parentGoalId]",
      goalProjects:
        "id,[workspaceId+live],&[workspaceId+data.goalId+data.projectId]",
      goalHistory:
        "id,[workspaceId+live],&[workspaceId+data.goalId+data.goalVersion]",
    });
    this.db.version(9).stores({
      recurrenceRules:
        "id,[workspaceId+live],&[workspaceId+data.taskId+data.effectiveOn]",
      recurringExecutions:
        "id,[workspaceId+live],[workspaceId+data.taskId+data.periodStart]",
    });
    this.db.version(10).stores({
      budgetTemplates: "id,[workspaceId+live],&[workspaceId+data.effectiveOn]",
      budgetOverrides: "id,[workspaceId+live],&[workspaceId+data.date]",
    });
    this.db.version(11).stores({
      planItems:
        "id,[workspaceId+live],[workspaceId+data.date],[workspaceId+data.taskId]",
    });
    this.db.version(12).stores({
      reflections: "id,[workspaceId+live],[workspaceId+data.start]",
    });
  }
  private readonly notify;
  async initialize(
    seed: (
      tx: ProjectTransaction,
      identity: PersonalWorkspace,
    ) => Promise<void>,
  ): Promise<PersonalWorkspace & { organicDefault: boolean }> {
    if (!this.db.isOpen()) {
      try {
        await this.db.open();
        this.notify("ready");
      } catch (error) {
        this.notify("failed");
        throw error;
      }
    }
    return this.db.transaction("rw", this.db.tables, async (tx) => {
      const installation = tx.table<Installation, string>("installation");
      let row = await installation.get("local");
      if (!row) {
        row = {
          slot: "local",
          defaultGeneration: 1,
          userId: entityIdSchema.parse(crypto.randomUUID()),
          deviceId: entityIdSchema.parse(crypto.randomUUID()),
          workspaceId: workspaceIdSchema.parse(crypto.randomUUID()),
          createdAt: utcInstantSchema.parse(new Date().toISOString()),
        };
        await installation.add(row);
      }
      const identity = {
        userId: row.userId,
        deviceId: row.deviceId,
        workspaceId: row.workspaceId,
      };
      await Dexie.waitFor(
        seed(repositories(tx, identity.workspaceId), identity),
      );
      return { ...identity, organicDefault: row.defaultGeneration === 1 };
    });
  }
  transaction<T>(
    space: WorkspaceId,
    work: (tx: ProjectTransaction) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction("rw", backupTables, (tx) =>
      Dexie.waitFor(work(repositories(tx, space))),
    );
  }
  private async readSnapshot(tx: Transaction, space: WorkspaceId) {
    const data = {} as Backup["data"];
    for (const key of backupTables) {
      const rows = await tx.table(key).toArray();
      data[key] = rows.map((row) => {
        if (
          row.workspaceId !== space ||
          row.data.workspaceId !== space ||
          row.id !== row.data.id ||
          row.live !== Number(row.data.deletedAt === null) ||
          (key === "categories" && row.slug !== row.data.slug)
        )
          throw new StorageError("conflict");
        return row.data;
      });
    }
    return data;
  }
  snapshot(space: WorkspaceId) {
    return this.db.transaction("r", backupTables, (tx) =>
      this.readSnapshot(tx, space),
    );
  }
  restore(
    space: WorkspaceId,
    prepare: Parameters<BackupStorage["restore"]>[1],
  ) {
    return this.db.transaction("rw", backupTables, async (tx) => {
      const data = prepare(await this.readSnapshot(tx, space));
      if (!data) return;
      // Only the preinstalled templates may be replaced. All other stores are insert-only.
      await tx.table("categories").clear();
      for (const key of backupTables) {
        await tx.table(key).bulkAdd(
          data[key].map((row) => ({
            id: row.id,
            workspaceId: space,
            live: Number(row.deletedAt === null),
            data: row,
            ...("slug" in row ? { slug: row.slug } : {}),
          })),
        );
      }
    });
  }
  close() {
    this.db.close();
  }
}
