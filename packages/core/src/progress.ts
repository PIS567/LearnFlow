import { aggregate } from "../../progress-engine/src";
import type { EntityId, WorkspaceId } from "@learnflow/shared-types";
import {
  eventInput,
  type EventInput,
  type Metric,
  type ProgressEvent,
} from "@learnflow/schemas";
import type { ProjectStorage, ProjectTransaction } from "@learnflow/storage";
import {
  configuration,
  nextVersion,
  writable,
  type Environment,
} from "./metrics";

import { visibleTasks } from "./derived";
export async function appendEvent(
  tx: ProjectTransaction,
  p: EntityId,
  raw: EventInput,
  version: string,
  env: Environment,
) {
  const fields = eventInput.parse(raw);
  const { items } = await configuration(tx, p);
  const metric = items.find((m) => m.id === fields.metricId);
  if (!metric || metric.version !== version) throw Error("指标已变化，请刷新");
  const project = await writable(tx, p);
  if ((metric.aggregation === "SUM") !== (fields.operation === "ADD"))
    throw Error("记录方式不匹配");
  if (metric.inputMode !== "MANUAL" || fields.sourceKey)
    throw Error("自动指标不接受手填");
  if (
    fields.nodeId &&
    !(await visibleTasks(tx, p)).some((n) => n.id === fields.nodeId)
  )
    throw Error("任务不可用");
  if (
    metric.metricType === "PERCENT" &&
    (Number(fields.value) < 0 || Number(fields.value) > 100)
  )
    throw Error("百分比越界");
  const events = await tx.all("events");
  const duplicate = events.find((e) => e.id === fields.id);
  if (duplicate) {
    if (
      duplicate.projectId !== p ||
      Object.entries(fields).some(
        ([k, v]) => duplicate[k as keyof ProgressEvent] !== v,
      )
    )
      throw Error("事件 ID 冲突");
    return duplicate;
  }
  const now = env.now();
  if (fields.replacesId) {
    const prior = events.find(
      (e) =>
        e.id === fields.replacesId && e.metricId === metric.id && !e.deletedAt,
    );
    if (!prior) throw Error("原记录已变化");
    await tx.save("events", {
      ...prior,
      deletedAt: now,
      version: nextVersion(prior.version),
    });
  }
  const row = {
    ...fields,
    workspaceId: project.workspaceId,
    projectId: p,
    createdAt: now,
    deletedAt: null,
    version: "1",
  };
  await tx.save("events", row);
  return row;
}
export async function progress(
  tx: ProjectTransaction,
  p: EntityId,
  node?: EntityId,
) {
  const state = await configuration(tx, p);
  const events = (await tx.all("events")).filter(
    (e) => e.projectId === p && !e.deletedAt && (!node || node === e.nodeId),
  );
  const summaries = state.items.map((metric) => {
    return summarize(
      metric,
      events.filter((e) => e.metricId === metric.id),
    );
  });
  const activities = (await tx.all("activities")).filter(
    (a) => !a.deletedAt && a.projectId === p,
  );
  const ids = new Set(activities.map((a) => a.id));
  const seconds = node
    ? (await tx.all("allocations"))
        .filter(
          (r) => !r.deletedAt && r.taskId === node && ids.has(r.activityId),
        )
        .reduce((sum, r) => sum + r.allocatedDurationSeconds, 0)
    : activities.reduce((sum, a) => sum + a.durationSeconds, 0);
  const rating = (await tx.all("logs"))
    .filter(
      (l) =>
        !l.deletedAt &&
        l.projectId === p &&
        l.mastery != null &&
        (!node || l.nodeId === node),
    )
    .sort(
      (a, b) =>
        b.logDate.localeCompare(a.logDate) ||
        b.createdAt.localeCompare(a.createdAt),
    )[0];
  const leaves = (await visibleTasks(tx, p)).filter(
    (t) => t.nodeType === "TASK" && t.executionMode === "ONCE",
  );
  const finished = leaves.filter((t) => t.status === "DONE").length;
  return {
    seconds,
    mastery: rating?.mastery ?? null,
    finished,
    taskCount: leaves.length,
    ...state,
    summaries,
    main: summaries.find((s) => s.metric.isPrimary),
    events: events.sort(
      (a, b) =>
        b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id),
    ),
  };
}
export function summarize(
  metric: Metric,
  samples: Parameters<typeof aggregate>[1],
) {
  return { metric, ...aggregate(metric, samples) };
}
export class ProgressService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read(p: EntityId, node?: EntityId) {
    return this.db.transaction(this.space, (tx) => progress(tx, p, node));
  }
  record(p: EntityId, input: EventInput, version: string) {
    return this.db.transaction(this.space, (tx) =>
      appendEvent(tx, p, input, version, this.env),
    );
  }
  withdraw(p: EntityId, id: EntityId) {
    return this.db.transaction(this.space, async (tx) => {
      await writable(tx, p);
      const row = (await tx.all("events")).find(
        (e) => e.id === id && e.projectId === p,
      );
      if (!row || row.sourceKey) throw Error("无法撤回");
      if (!row.deletedAt)
        await tx.save("events", {
          ...row,
          version: nextVersion(row.version),
          deletedAt: this.env.now(),
        });
    });
  }
}
