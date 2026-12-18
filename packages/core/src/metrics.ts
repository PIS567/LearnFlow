import {
  categoryTemplateSchema,
  entityIdSchema,
  metricInput,
  type Metric,
  type MetricInput,
} from "@learnflow/schemas";
import type {
  EntityId,
  WorkspaceId,
  UtcInstant,
} from "@learnflow/shared-types";
import {
  StorageError,
  type ProjectStorage,
  type ProjectTransaction,
} from "@learnflow/storage";
export type Environment = { now: () => UtcInstant; newId: () => EntityId };
export const nextVersion = (value: string) => String(BigInt(value) + 1n);
export async function writable(tx: ProjectTransaction, id: EntityId) {
  const project = await tx.projects.get(id);
  if (!project || project.status === "ARCHIVED")
    throw Error("项目已归档或不存在");
  return project;
}
export function revision(rows: { id: string; version: string }[]) {
  return rows
    .map((m) => m.id + "@" + m.version)
    .sort()
    .join(",");
}
export async function configuration(
  tx: ProjectTransaction,
  projectId: EntityId,
) {
  const p = await tx.projects.get(projectId);
  if (!p) throw Error("项目不存在");
  const rows = (await tx.all("metrics")).filter(
    (m) => m.projectId === projectId,
  );
  const items = rows.filter((m) => !m.deletedAt);
  return {
    items,
    primary: items.find((m) => m.isPrimary),
    stamp: p.version + ":" + revision(rows),
  };
}
export class MetricService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read(id: EntityId) {
    return this.db.transaction(this.space, (tx) => configuration(tx, id));
  }
  initialize(projectId: EntityId, id: EntityId) {
    return this.db.transaction(this.space, async (tx) => {
      const p = await writable(tx, projectId),
        state = await configuration(tx, projectId);
      if (state.items.length) return state;
      const template = categoryTemplateSchema.parse(p.settings.template).metric;
      return this.change(tx, projectId, state.stamp, {
        type: "save",
        id,
        fields: {
          name: template.name,
          unit: template.unit,
          metricType: template.kind,
          metricRole:
            template.kind === "DURATION" ? "INVESTMENT" : "COMPLETION",
          targetValue: null,
          isPrimary: true,
          inputMode: "MANUAL",
          aggregation: "SUM",
        },
      });
    });
  }
  apply(projectId: EntityId, stamp: string, cmd: MetricCommand) {
    return this.db.transaction(this.space, (tx) =>
      this.change(tx, projectId, stamp, cmd),
    );
  }
  private async change(
    tx: ProjectTransaction,
    projectId: EntityId,
    stamp: string,
    cmd: MetricCommand,
  ) {
    await writable(tx, projectId);
    const state = await configuration(tx, projectId),
      id = entityIdSchema.parse(cmd.id),
      old = state.items.find((m) => m.id === id);
    const fields =
      cmd.type === "save" ? metricInput.parse(cmd.fields) : undefined;
    if (
      old &&
      fields &&
      Object.entries(fields).every(([k, v]) => old[k as keyof Metric] === v)
    )
      return state;
    if (cmd.type === "primary" && old?.isPrimary) return state;
    if (state.stamp !== stamp || (!old && !fields))
      throw new StorageError("conflict");
    if (
      fields &&
      old &&
      (
        [
          "unit",
          "aggregation",
          "metricType",
          "inputMode",
          "metricRole",
        ] as const
      ).some((k) => fields[k] !== old[k]) &&
      (await tx.all("events")).some((e) => e.metricId === id)
    )
      throw Error("此指标已有历史，请新建指标");
    const now = this.env.now();
    const changes =
      fields ??
      (cmd.type === "primary"
        ? { isPrimary: true }
        : { deletedAt: now, isPrimary: false });
    const entry = {
      ...(old ?? {
        workspaceId: this.space,
        projectId,
        id,
        createdAt: now,
        deletedAt: null,
        displayConfig: {},
      }),
      ...changes,
      version: nextVersion(old?.version ?? "0"),
      updatedAt: now,
    } as Metric;
    const primary = state.primary;
    if (entry.isPrimary && primary && primary.id !== id)
      await tx.save("metrics", {
        ...primary,
        isPrimary: false,
        updatedAt: now,
        version: nextVersion(primary.version),
      });
    await tx.save("metrics", entry);
    await syncCompletions(tx, projectId, this.env);
    return configuration(tx, projectId);
  }
}
type MetricCommand =
  | { type: "save"; id: EntityId; fields: MetricInput }
  | { type: "primary" | "remove"; id: EntityId };

import { syncCompletions } from "./derived";
