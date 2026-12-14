import type {
  EntityId,
  WorkspaceEntity,
  WorkspaceId,
  LearningProject,
  LearningCategory,
} from "@learnflow/shared-types";
import {
  decodeTask,
  decodeOccurrence,
  taskDtoSchema,
  occurrenceDtoSchema,
  type TaskOccurrence,
  type LearningTask,
  type TaskDto,
  type OccurrenceDto,
  decodeProject,
  encodeProject,
  decodeCategory,
  encodeCategory,
} from "@learnflow/schemas";
import type { ProjectDto, CategoryDto } from "@learnflow/schemas";

export interface Repository<T extends WorkspaceEntity> {
  get(id: EntityId): Promise<T | undefined>;
  list(): Promise<T[]>;
  put(entity: T, expectedVersion: bigint | null): Promise<void>;
}
interface TreeRepository<T extends WorkspaceEntity> extends Pick<
  Repository<T>,
  "put"
> {
  includingHidden(projectId: EntityId): Promise<T[]>;
}
export interface ProjectTransaction {
  tasks: TreeRepository<LearningTask>;
  occurrences: TreeRepository<TaskOccurrence>;
  projects: Repository<LearningProject>;
  categories: Repository<LearningCategory>;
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
export interface StoredRow {
  id: EntityId;
  workspaceId: WorkspaceId;
  live: 0 | 1;
}
export interface ProjectRow extends StoredRow {
  data: ProjectDto;
}
export interface CategoryRow extends StoredRow {
  data: CategoryDto;
  slug: string;
}
export interface TaskRow extends StoredRow {
  data: TaskDto;
}
export interface OccurrenceRow extends StoredRow {
  data: OccurrenceDto;
}
export interface TreeRows<
  Row extends TaskRow | OccurrenceRow,
> extends RowAccess<Row> {
  inProject(space: WorkspaceId, projectId: EntityId): Promise<Row[]>;
}
export interface RowAccess<Row extends StoredRow> {
  find(id: EntityId): Promise<Row | undefined>;
  live(space: WorkspaceId): Promise<Row[]>;
  save(row: Row): Promise<void>;
}
function scopedRepository<T extends WorkspaceEntity, Row extends StoredRow>(
  space: WorkspaceId,
  rows: RowAccess<Row>,
  encode: (value: T) => Row,
  decode: (row: Row) => T,
): Repository<T> {
  let pending = Promise.resolve();
  return {
    async get(id) {
      await pending;
      const row = await rows.find(id);
      return row?.workspaceId === space && row.live ? decode(row) : undefined;
    },
    async list() {
      await pending;
      return (await rows.live(space)).map(decode);
    },
    async put(entity, expected) {
      const row = encode(entity);
      const version = entity.version;
      const write = pending.then(async () => {
        const previous = await rows.find(row.id);
        if (
          row.workspaceId !== space ||
          (previous && previous.workspaceId !== space)
        )
          throw new StorageError("wrong-space");
        if (
          (previous ? decode(previous).version : null) !== expected ||
          version !== (expected ?? 0n) + 1n
        )
          throw new StorageError("conflict");
        await rows.save(row);
      });
      pending = write.catch(() => {});
      await write;
    },
  };
}
function keys(
  dto: ProjectDto | CategoryDto | TaskDto | OccurrenceDto,
): StoredRow {
  return {
    id: dto.id,
    workspaceId: dto.workspaceId,
    live: dto.deletedAt === null ? 1 : 0,
  };
}
function treeRepository<
  T extends WorkspaceEntity,
  R extends TaskRow | OccurrenceRow,
>(
  space: WorkspaceId,
  rows: TreeRows<R>,
  encode: (value: T) => R,
  decode: (row: R) => T,
): TreeRepository<T> {
  return {
    put: scopedRepository(space, rows, encode, decode).put,
    async includingHidden(projectId) {
      const result = await rows.inProject(space, projectId);
      return result.map((row) => {
        if (
          row.workspaceId !== space ||
          row.data.workspaceId !== space ||
          row.id !== row.data.id ||
          row.data.projectId !== projectId ||
          row.live !== Number(!row.data.deletedAt)
        )
          throw new StorageError("conflict");
        return decode(row);
      });
    },
  };
}
export function createRepositories(
  space: WorkspaceId,
  projects: RowAccess<ProjectRow>,
  categories: RowAccess<CategoryRow>,
  tasks: TreeRows<TaskRow>,
  occurrences: TreeRows<OccurrenceRow>,
): ProjectTransaction {
  return {
    tasks: treeRepository<LearningTask, TaskRow>(
      space,
      tasks,
      (t) => {
        const data = taskDtoSchema.parse({
          ...t,
          version: t.version.toString(),
        });
        return { ...keys(data), data };
      },
      (r) => decodeTask(r.data),
    ),
    occurrences: treeRepository<TaskOccurrence, OccurrenceRow>(
      space,
      occurrences,
      (o) => {
        const data = occurrenceDtoSchema.parse({
          ...o,
          version: o.version.toString(),
        });
        return { ...keys(data), data };
      },
      (r) => decodeOccurrence(r.data),
    ),
    projects: scopedRepository(
      space,
      projects,
      (value) => {
        const data = encodeProject(value);
        return { ...keys(data), data };
      },
      (row) => decodeProject(row.data),
    ),
    categories: scopedRepository(
      space,
      categories,
      (value) => {
        const data = encodeCategory(value);
        return { ...keys(data), data, slug: data.slug };
      },
      (row) => decodeCategory(row.data),
    ),
  };
}
