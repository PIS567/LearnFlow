declare const brand: unique symbol;
type Branded<T, Name extends string> = T & { readonly [brand]: Name };
export type EntityId = Branded<string, "EntityId">;
export type WorkspaceId = Branded<string, "WorkspaceId">;
export type UtcInstant = Branded<string, "UtcInstant">;
export type BusinessDate = Branded<string, "BusinessDate">;
export type DurationSeconds = Branded<number, "DurationSeconds">;
export type DecimalValue = Branded<string, "DecimalValue">;
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface PersonalWorkspace {
  workspaceId: WorkspaceId;
  userId: EntityId;
  deviceId: EntityId;
}

export interface WorkspaceEntity {
  id: EntityId;
  workspaceId: WorkspaceId;
  version: bigint;
  createdAt: UtcInstant;
  updatedAt: UtcInstant;
  deletedAt: UtcInstant | null;
}

export const projectStatuses = [
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "COMPLETED",
  "ARCHIVED",
] as const;
export interface LearningProject extends WorkspaceEntity {
  categoryId: EntityId;
  createdBy: EntityId;
  title: string;
  description: string | null;
  goal: string | null;
  status: (typeof projectStatuses)[number];
  priority: number;
  startDate: BusinessDate | null;
  targetDate: BusinessDate | null;
  tags: string[];
  settings: Record<string, JsonValue>;
}
export * from "./category";
