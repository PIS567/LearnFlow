import Dexie, { type Table, type Transaction } from "dexie";
import {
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
} from "./repository";

interface Installation extends PersonalWorkspace {
  slot: "local";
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
function repositories(tx: Transaction, space: WorkspaceId) {
  return createRepositories(
    space,
    indexedRows<ProjectRow>(tx.table("projects")),
    indexedRows<CategoryRow>(tx.table("categories")),
  );
}
export class DexieStorage implements ProjectStorage {
  private readonly db: Dexie;
  constructor(name = "learnflow-local") {
    this.db = new Dexie(name);
    this.db.version(1).stores({
      installation: "slot",
      projects: "id,[workspaceId+live]",
      categories: "id,[workspaceId+live],&[workspaceId+slug]",
    });
  }
  initialize(
    seed: (
      tx: ProjectTransaction,
      identity: PersonalWorkspace,
    ) => Promise<void>,
  ): Promise<PersonalWorkspace> {
    return this.db.transaction("rw", this.db.tables, async (tx) => {
      const installation = tx.table<Installation, string>("installation");
      let row = await installation.get("local");
      if (!row) {
        row = {
          slot: "local",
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
      return identity;
    });
  }
  transaction<T>(
    space: WorkspaceId,
    work: (tx: ProjectTransaction) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction("rw", ["projects", "categories"], (tx) =>
      Dexie.waitFor(work(repositories(tx, space))),
    );
  }
  close() {
    this.db.close();
  }
}
