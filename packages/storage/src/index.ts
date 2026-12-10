import { decodeProject, encodeProject } from "@learnflow/schemas";
import type { ProjectDto } from "@learnflow/schemas";
import type {
  EntityId,
  LearningProject,
  WorkspaceId,
  WorkspaceEntity,
} from "@learnflow/shared-types";

export interface Repository<T extends WorkspaceEntity> {
  get(id: EntityId): Promise<T | undefined>;
  list(): Promise<T[]>;
  put(entity: T, expectedVersion: bigint | null): Promise<void>;
}
export interface ProjectTransaction {
  projects: Repository<LearningProject>;
}
export interface ProjectStorage {
  transaction<T>(
    workspaceId: WorkspaceId,
    work: (tx: ProjectTransaction) => Promise<T>,
  ): Promise<T>;
}

export class StorageError extends Error {
  constructor(readonly code: "wrong-space" | "conflict" | "closed") {
    super(code);
  }
}

// The numeric key is indexable in IndexedDB. Tombstones retain the original UUID.
export interface ProjectRow {
  id: EntityId;
  workspaceId: WorkspaceId;
  live: 0 | 1;
  data: ProjectDto;
}
export function toProjectRow(project: LearningProject): ProjectRow {
  const data = encodeProject(project);
  return {
    id: data.id,
    workspaceId: data.workspaceId,
    live: data.deletedAt === null ? 1 : 0,
    data,
  };
}
export function assertWrite(
  workspaceId: WorkspaceId,
  next: WorkspaceEntity,
  previous: WorkspaceEntity | undefined,
  expected: bigint | null,
) {
  if (
    next.workspaceId !== workspaceId ||
    (previous && previous.workspaceId !== workspaceId)
  )
    throw new StorageError("wrong-space");
  if (
    (previous?.version ?? null) !== expected ||
    next.version !== (expected ?? 0n) + 1n
  )
    throw new StorageError("conflict");
}

export class MemoryProjectStorage implements ProjectStorage {
  private rows = new Map<EntityId, ProjectRow>();
  private pending: Promise<unknown> = Promise.resolve();

  transaction<T>(
    space: WorkspaceId,
    work: (tx: ProjectTransaction) => Promise<T>,
  ): Promise<T> {
    const run = this.pending.then(async () => {
      const rows = new Map(this.rows);
      let active = true;
      function assertActive() {
        if (!active) throw new StorageError("closed");
      }
      const projects: Repository<LearningProject> = {
        async get(id) {
          assertActive();
          const row = rows.get(id);
          return row?.workspaceId === space && row.live
            ? decodeProject(row.data)
            : undefined;
        },
        async list() {
          assertActive();
          return [...rows.values()]
            .filter((row) => row.workspaceId === space && row.live)
            .map((row) => decodeProject(row.data));
        },
        async put(project, expected) {
          assertActive();
          const previous = rows.get(project.id);
          assertWrite(
            space,
            project,
            previous && decodeProject(previous.data),
            expected,
          );
          rows.set(project.id, toProjectRow(project));
        },
      };
      try {
        const result = await work({ projects });
        this.rows = rows;
        return result;
      } finally {
        active = false;
      }
    });
    this.pending = run.catch(() => {});
    return run;
  }
}
