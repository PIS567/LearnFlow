import type { EntityId, WorkspaceId } from "@learnflow/shared-types";
import { createRepositories, StorageError } from "./repository";
import type {
  ProjectTransaction,
  ProjectStorage,
  ProjectRow,
  CategoryRow,
  RowAccess,
  StoredRow,
  TaskRow,
  RecordRow,
  OccurrenceRow,
  TreeRows,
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
function treeRows<R extends TaskRow | OccurrenceRow>(
  data: Map<EntityId, R>,
  ensureActive: () => void,
): TreeRows<R> {
  return {
    ...memoryRows(data, ensureActive),
    async inProject(space, id) {
      ensureActive();
      return [...data.values()].filter(
        (row) => row.workspaceId === space && row.data.projectId === id,
      );
    },
  };
}
export class MemoryProjectStorage implements ProjectStorage {
  private records = new Map<string, Map<EntityId, RecordRow>>();
  private tasks = new Map<EntityId, TaskRow>();
  private occurrences = new Map<EntityId, OccurrenceRow>();
  private projects = new Map<EntityId, ProjectRow>();
  private categories = new Map<EntityId, CategoryRow>();
  private pending: Promise<unknown> = Promise.resolve();
  transaction<T>(
    space: WorkspaceId,
    work: (tx: ProjectTransaction) => Promise<T>,
  ): Promise<T> {
    const run = this.pending.then(async () => {
      const tasks = new Map(this.tasks),
        occurrences = new Map(this.occurrences);
      const projects = new Map(this.projects);
      const categories = new Map(this.categories);
      const records = new Map(
        [...this.records].map(([k, v]) => [k, new Map(v)]),
      );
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
            treeRows(tasks, ensureActive),
            treeRows(occurrences, ensureActive),
            (key) => {
              const rows = records.get(key) ?? new Map<EntityId, RecordRow>();
              records.set(key, rows);
              return {
                ...memoryRows(rows, ensureActive),
                async includingDeleted() {
                  ensureActive();
                  return [...rows.values()].filter(
                    (r) => r.workspaceId === space,
                  );
                },
              };
            },
          ),
        );
        this.records = records;
        this.tasks = tasks;
        this.occurrences = occurrences;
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
