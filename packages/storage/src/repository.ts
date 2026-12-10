import type {
  EntityId,
  WorkspaceEntity,
  WorkspaceId,
  LearningProject,
  LearningCategory,
} from "@learnflow/shared-types";
import {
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
export interface ProjectTransaction {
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
function keys(dto: ProjectDto | CategoryDto): StoredRow {
  return {
    id: dto.id,
    workspaceId: dto.workspaceId,
    live: dto.deletedAt === null ? 1 : 0,
  };
}
export function createRepositories(
  space: WorkspaceId,
  projects: RowAccess<ProjectRow>,
  categories: RowAccess<CategoryRow>,
): ProjectTransaction {
  return {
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
