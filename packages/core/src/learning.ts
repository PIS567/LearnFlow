import {
  quickInput,
  type QuickInput,
  type Activity,
  type Allocation,
} from "@learnflow/schemas";
import type { ProjectStorage, ProjectTransaction } from "@learnflow/storage";
import type { WorkspaceId, EntityId } from "@learnflow/shared-types";
import { appendEvent } from "./progress";
import { visibleTasks } from "./derived";
import { nextVersion, writable, type Environment } from "./metrics";
export async function allocate(
  tx: ProjectTransaction,
  a: Activity,
  parts: QuickInput["allocations"],
  env: Environment,
) {
  if (!parts.length) return;
  const projectId = a.projectId;
  if (!projectId) throw Error("请先选择项目");
  const tasks = await visibleTasks(tx, projectId);
  const seen = new Set<string>();
  let total = 0;
  for (const r of parts) {
    if (!tasks.some((t) => t.id === r.taskId) || seen.has(r.taskId))
      throw Error("任务不可用或重复");
    total += r.allocatedDurationSeconds;
    if (total > a.durationSeconds) throw Error("分配时长超过学习时长");
    seen.add(r.taskId);
    const now = env.now();
    await tx.save("allocations", {
      ...r,
      activityId: a.id,
      projectId,
      workspaceId: a.workspaceId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version: "1",
    } as Allocation);
  }
}
export async function history(tx: ProjectTransaction, p?: EntityId) {
  const projects = new Map((await tx.projects.list()).map((x) => [x.id, x]));
  const allocations = await tx.all("allocations");
  return (await tx.all("activities"))
    .filter(
      (a) =>
        !a.deletedAt &&
        (!p || a.projectId === p) &&
        (!a.projectId || projects.has(a.projectId)),
    )
    .map((a) => ({
      ...a,
      title: a.projectId ? projects.get(a.projectId)?.title : "自由学习",
      allocations: allocations.filter(
        (r) => r.activityId === a.id && !r.deletedAt,
      ),
    }))
    .sort(
      (a, b) =>
        b.logDate.localeCompare(a.logDate) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id.localeCompare(a.id),
    );
}
export async function quick(
  tx: ProjectTransaction,
  space: WorkspaceId,
  raw: QuickInput,
  env: Environment,
) {
  const { allocations, event, metricVersion, ...fields } =
    quickInput.parse(raw);
  if (fields.projectId) await writable(tx, fields.projectId);
  if (fields.startedAt || fields.endedAt) {
    if (
      !fields.startedAt ||
      !fields.endedAt ||
      Date.parse(fields.endedAt) - Date.parse(fields.startedAt) !==
        fields.durationSeconds * 1000
    )
      throw Error("时间区间与时长不一致");
  }
  const prior = (await tx.all("activities")).find((a) => a.id === fields.id);
  const now = env.now();
  const activity: Activity = {
    ...fields,
    workspaceId: space,
    version: "1",
    source: "MANUAL",
    sourceSessionId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    eventId: event?.id ?? null,
  };
  if (prior) {
    const rows = (await tx.all("allocations")).filter(
      (r) => !r.deletedAt && r.activityId === prior.id,
    );
    if (
      prior.deletedAt ||
      prior.source !== "MANUAL" ||
      prior.eventId !== activity.eventId ||
      Object.entries(fields).some(
        ([k, v]) => prior[k as keyof Activity] !== v,
      ) ||
      rows.length !== allocations.length ||
      allocations.some(
        (r) =>
          !rows.some(
            (x) =>
              x.id === r.id &&
              x.taskId === r.taskId &&
              x.allocatedDurationSeconds === r.allocatedDurationSeconds,
          ),
      )
    )
      throw Error("记录 ID 冲突");
  }
  if (event) {
    if (
      !fields.projectId ||
      !metricVersion ||
      event.replacesId ||
      (event.nodeId && !allocations.some((r) => r.taskId === event.nodeId))
    )
      throw Error("请核对指标和任务");
    await appendEvent(tx, fields.projectId, event, metricVersion, env);
  }
  if (prior) return prior;
  await tx.save("activities", activity);
  await allocate(tx, activity, allocations, env);
  return activity;
}
export class LearningService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  feedback(
    sessionId: EntityId,
    content: string,
    event?: import("@learnflow/schemas").EventInput,
    version?: string,
  ) {
    return this.db.transaction(this.space, async (tx) => {
      const row = (await tx.all("activities")).find(
        (a) => a.sourceSessionId === sessionId && !a.deletedAt,
      );
      if (!row) throw Error("学习活动不存在");
      if (row.eventId && row.eventId !== event?.id)
        throw Error("该次反馈已保存");
      if (row.projectId) await writable(tx, row.projectId);
      const result = content.trim() || row.content;
      if (row.content !== "专注学习" && row.content !== result)
        throw Error("该次反馈已保存，请重新读取");
      if (event) {
        if (!row.projectId || !version || event.replacesId)
          throw Error("请核对指标");
        await appendEvent(tx, row.projectId, event, version, this.env);
      }
      if (result !== row.content || (event && !row.eventId))
        await tx.save("activities", {
          ...row,
          content: result,
          eventId: event ? entityIdSchema.parse(event.id) : null,
          updatedAt: this.env.now(),
          version: nextVersion(row.version),
        });
    });
  }
  split(id: EntityId, version: string, parts: QuickInput["allocations"]) {
    return this.db.transaction(this.space, async (tx) => {
      const row = (await tx.all("activities")).find(
        (a) => a.id === id && !a.deletedAt,
      );
      if (!row?.projectId) throw Error("活动不可用");
      await writable(tx, row.projectId);
      const old = (await tx.all("allocations")).filter(
        (a) => a.activityId === id && !a.deletedAt,
      );
      if (
        parts.length === old.length &&
        parts.every((r) =>
          old.some(
            (x) =>
              x.taskId === r.taskId &&
              x.allocatedDurationSeconds === r.allocatedDurationSeconds,
          ),
        ) &&
        new Set(parts.map((x) => x.taskId)).size === parts.length
      )
        return;
      if (row.version !== version) throw Error("分配已变更，请刷新");
      const now = this.env.now();
      for (const a of old)
        await tx.save("allocations", {
          ...a,
          version: nextVersion(a.version),
          updatedAt: now,
          deletedAt: now,
        });
      await allocate(tx, row, parts, this.env);
      await tx.save("activities", {
        ...row,
        updatedAt: now,
        version: nextVersion(version),
      });
    });
  }
  list(p?: EntityId) {
    return this.db.transaction(this.space, (tx) => history(tx, p));
  }
  save(input: QuickInput) {
    return this.db.transaction(this.space, (tx) =>
      quick(tx, this.space, input, this.env),
    );
  }
}

import { entityIdSchema } from "@learnflow/schemas";
