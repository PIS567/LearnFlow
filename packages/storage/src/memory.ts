import type { EntityId, WorkspaceId } from "@learnflow/shared-types";
import { createRepositories, StorageError } from "./repository";
import type {
  ProjectTransaction,
  ProjectStorage,
  ProjectRow,
  CategoryRow,
  RowAccess,
  StoredRow,
} from "./repository";

function memoryRows<Row extends StoredRow>(
  data: Map<EntityId, Row>,
  ensureActive: () => void,
  checkUnique?: (row: Row) => void,
): RowAccess<Row> {
  return {
    async find(id) {
      ensureActive();
      return data.get(id);
    },
    async live(space) {
      ensureActive();
      return [...data.values()].filter(
        (row) => row.workspaceId === space && row.live,
      );
    },
    async save(row) {
      ensureActive();
      checkUnique?.(row);
      data.set(row.id, row);
    },
  };
}
export class MemoryProjectStorage implements ProjectStorage {
  private projects = new Map<EntityId, ProjectRow>();
  private categories = new Map<EntityId, CategoryRow>();
  private pending: Promise<unknown> = Promise.resolve();
  transaction<T>(
    space: WorkspaceId,
    work: (tx: ProjectTransaction) => Promise<T>,
  ): Promise<T> {
    const run = this.pending.then(async () => {
      const projects = new Map(this.projects);
      const categories = new Map(this.categories);
      let active = true;
      function ensureActive() {
        if (!active) throw new StorageError("closed");
      }
      const categoryRows = memoryRows(categories, ensureActive, (row) => {
        for (const old of categories.values()) {
          if (
            old.id !== row.id &&
            row.workspaceId === old.workspaceId &&
            row.slug === old.slug
          )
            throw new StorageError("conflict");
        }
      });
      try {
        const result = await work(
          createRepositories(
            space,
            memoryRows(projects, ensureActive),
            categoryRows,
          ),
        );
        this.projects = projects;
        this.categories = categories;
        return result;
      } finally {
        active = false;
      }
    });
    this.pending = run.catch(() => {});
    return run;
  }
}
