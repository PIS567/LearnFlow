export type {
  Repository,
  ProjectTransaction,
  ProjectStorage,
} from "./repository";
export { StorageError } from "./repository";
export { MemoryProjectStorage } from "./memory";
import type { Backup } from "@learnflow/schemas";
import type { WorkspaceId } from "@learnflow/shared-types";
export interface BackupStorage {
  snapshot(space: WorkspaceId): Promise<Backup["data"]>;
  restore(
    space: WorkspaceId,
    prepare: (current: Backup["data"]) => Backup["data"] | undefined,
  ): Promise<void>;
}
