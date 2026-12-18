import { z } from "zod";
import {
  entityFields,
  entityIdSchema as id,
  utcInstantSchema as time,
} from "./scalars";
import type { EntityId } from "@learnflow/shared-types";

export const legacyNode = z.strictObject({
  ...entityFields,
  projectId: id,
  parentId: id.nullable(),
  nodeType: z.enum(["STAGE", "TASK", "MILESTONE"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().nullable(),
  status: z.enum(["TODO", "IN_PROGRESS", "DONE"]),
  sortOrder: z.int32(),
  estimatedMinutes: z.int32().nonnegative().nullable(),
  weight: z
    .string()
    .regex(/^(0|[1-9]\d{0,4})(\.\d{1,3})?$/)
    .refine((v) => /[1-9]/.test(v)),
  completionCriteria: z.record(z.string(), z.json()),
  dueAt: time.nullable(),
  completedAt: time.nullable(),
});
const leafMode = z.enum(["MANUAL", "METRIC", "CHECKLIST"]);
const mode = leafMode.or(z.literal("PARENT_CONFIRMATION"));
const openStatus = z.enum(["TODO", "IN_PROGRESS"]);
const taskFields = legacyNode.extend({
  status: legacyNode.shape.status.or(z.literal("AWAITING_CONFIRMATION")),
  archivedAt: time.nullable(),
  legacyCompletedAt: time.nullable(),
  priority: z.int().min(-32768).max(32767),
  executionMode: z.enum(["ONCE", "RECURRING"]),
  completionMode: mode,
  leafMode,
});
const checklist = z.array(z.string().trim().min(1)).min(1);
const target = z.number().positive().max(Number.MAX_SAFE_INTEGER);
function criteriaValid(
  task: z.output<typeof taskFields> | z.output<typeof form>,
) {
  const c = task.completionCriteria;
  if (task.leafMode === "CHECKLIST")
    return checklist.safeParse(c.items).success;
  if (task.leafMode === "METRIC") return target.safeParse(c.target).success;
  return true;
}
export const taskDtoSchema = taskFields
  .refine(criteriaValid)
  .refine(
    (t) =>
      (t.status === "DONE") === !!t.completedAt &&
      !(t.archivedAt && t.deletedAt) &&
      (t.executionMode === "ONCE" || t.status === "TODO"),
  );
export const occurrenceDtoSchema = z
  .strictObject({
    ...entityFields,
    projectId: id,
    taskId: id,
    ruleVersion: z.null(),
    periodStart: z.null(),
    deletedAt: z.null(),
    history: z
      .array(
        z.strictObject({
          completedAt: time,
          reopenedAt: time.nullable(),
          previous: openStatus
            .or(z.literal("AWAITING_CONFIRMATION"))
            .nullable(),
          mode: mode.nullable(),
        }),
      )
      .min(1),
  })
  .refine((o) =>
    o.history.every((h) =>
      h.previous === null
        ? h.mode === null && !!h.reopenedAt
        : h.mode !== null &&
          (h.previous === "AWAITING_CONFIRMATION") ===
            (h.mode === "PARENT_CONFIRMATION"),
    ),
  )
  .refine((o) => o.history.slice(0, -1).every((h) => !!h.reopenedAt));

export type TaskDto = z.output<typeof taskDtoSchema>;
export type OccurrenceDto = z.output<typeof occurrenceDtoSchema>;
export type LearningTask = Omit<TaskDto, "version"> & { version: bigint };
export type TaskOccurrence = Omit<OccurrenceDto, "version"> & {
  version: bigint;
};
export function decodeTask(input: unknown): LearningTask {
  const row = taskDtoSchema.parse(input);
  return { ...row, version: BigInt(row.version) };
}
export function decodeOccurrence(input: unknown): TaskOccurrence {
  const row = occurrenceDtoSchema.parse(input);
  return { ...row, version: BigInt(row.version) };
}
const form = taskFields.pick({
  title: true,
  description: true,
  nodeType: true,
  estimatedMinutes: true,
  dueAt: true,
  priority: true,
  executionMode: true,
  leafMode: true,
  completionCriteria: true,
});
const fields = form
  .extend({
    description: form.shape.description.default(null),
    nodeType: form.shape.nodeType.default("TASK"),
    estimatedMinutes: form.shape.estimatedMinutes.default(null),
    dueAt: form.shape.dueAt.default(null),
    priority: form.shape.priority.default(0),
    executionMode: form.shape.executionMode.default("ONCE"),
    leafMode: leafMode.default("MANUAL"),
    completionCriteria: form.shape.completionCriteria.default({}),
  })
  .refine(criteriaValid);
export type TaskInput = z.input<typeof fields>;
export const taskCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("create"),
    id,
    parentId: id.nullable(),
    fields,
  }),
  z.strictObject({ type: z.literal("edit"), id, fields: form.partial() }),
  z.strictObject({
    type: z.literal("move"),
    id,
    parentId: id.nullable(),
    before: id.nullable(),
  }),
  z.strictObject({ type: z.literal("start"), id }),
  z.strictObject({
    type: z.literal("complete"),
    id,
    confirmed: z.literal(true),
    value: z.number().optional(),
    checked: z.array(z.boolean()).optional(),
  }),
  z.strictObject({
    type: z.literal("confirmParent"),
    id,
    confirmed: z.literal(true),
  }),
  z.strictObject({
    type: z.literal("reopen"),
    id,
    to: z.enum(["previous", "TODO"]),
  }),
  z.strictObject({ type: z.enum(["archive", "delete", "restore"]), id }),
]);
export type TaskCommand = z.input<typeof taskCommandSchema>;

// Structural checks include tombstones. Only live direct children affect readiness.
type TreeRow = Pick<
  TaskDto,
  | "id"
  | "projectId"
  | "parentId"
  | "deletedAt"
  | "archivedAt"
  | "executionMode"
  | "status"
>;
export function indexTasks<T extends TreeRow>(rows: T[]) {
  const byId = new Map(rows.map((t) => [t.id, t]));
  const children = new Map<EntityId | null, T[]>();
  const depths = new Map<EntityId, number>();
  for (const [i, t] of rows.entries()) {
    const siblings = children.get(t.parentId) ?? [];
    siblings.push(t);
    children.set(t.parentId, siblings);
    let parent = t.parentId,
      depth = 1;
    const visited = new Set([t.id]);
    while (parent) {
      const p = byId.get(parent);
      const path = "nodes." + i + ".parentId：";
      if (!p || p.projectId !== t.projectId)
        throw new Error(path + "父任务不存在或跨项目");
      if (visited.has(parent)) throw new Error(path + "存在环");
      visited.add(parent);
      if (++depth > 5) throw new Error(path + "超过五层");
      if (p.executionMode === "RECURRING")
        throw new Error(path + "重复任务只能作为叶子");
      parent = p.parentId;
    }
    depths.set(t.id, depth);
  }
  const bottomUp = [...rows].sort(
    (a, b) => depths.get(b.id)! - depths.get(a.id)!,
  );
  const active = (parent: EntityId | null) =>
    (children.get(parent) ?? []).filter((t) => !t.deletedAt && !t.archivedAt);
  return { byId, children, depths, bottomUp, active };
}
export function upgradeTasks(old: z.output<typeof legacyNode>[]): TaskDto[] {
  const tasks = old.map((n): TaskDto => {
    if ((n.status === "DONE") !== !!n.completedAt)
      throw new Error("旧任务完成时间不一致");
    return {
      ...n,
      executionMode: "ONCE",
      priority: 0,
      leafMode: "MANUAL",
      completionMode: "MANUAL",
      archivedAt: null,
      legacyCompletedAt: n.completedAt,
    };
  });
  const tree = indexTasks(tasks);
  for (const t of tree.bottomUp) {
    const children = tree.active(t.id);
    if (!children.length) continue;
    t.completionMode = "PARENT_CONFIRMATION";
    if (children.every((c) => c.status === "DONE")) {
      // A legacy DONE flag cannot prove explicit parent confirmation.
      t.status = "AWAITING_CONFIRMATION";
      t.completedAt = null;
    } else if (t.status === "DONE") {
      t.status = "IN_PROGRESS";
      t.completedAt = null;
    }
  }
  return tasks;
}

export const edgeSchema = z.strictObject({
  ...entityFields,
  projectId: id,
  nodeId: id,
  prerequisiteNodeId: id,
});
export type Edge = z.output<typeof edgeSchema>;
export const batchSchema = z.strictObject({
  type: z.literal("batch"),
  id,
  create: z
    .array(z.strictObject({ id, parentId: id.nullable(), fields }))
    .default([]),
  moves: z
    .array(
      z.strictObject({
        id,
        parentId: id.nullable(),
        before: id.nullable().default(null),
      }),
    )
    .default([]),
  link: z
    .array(
      edgeSchema.pick({ id: true, nodeId: true, prerequisiteNodeId: true }),
    )
    .default([]),
  unlink: z.array(id).default([]),
});
export type Batch = z.input<typeof batchSchema>;
export function checkEdges(
  nodes: Pick<TaskDto, "projectId" | "id" | "title" | "executionMode">[],
  edges: Pick<
    Edge,
    "nodeId" | "prerequisiteNodeId" | "projectId" | "deletedAt"
  >[],
) {
  const byId = new Map(nodes.map((n) => [n.id, n])),
    graph = new Map<EntityId, Set<EntityId>>();
  for (const [i, e] of edges.entries()) {
    const a = byId.get(e.prerequisiteNodeId),
      b = byId.get(e.nodeId),
      path = "dependencies." + i;
    if (a?.projectId !== e.projectId || b?.projectId !== e.projectId)
      throw Error(path + "：端点不存在或跨项目");
    if (e.deletedAt) continue;
    if (a.executionMode === "RECURRING")
      throw Error(path + "：周期前置暂不可用");
    const out = graph.get(a.id) ?? new Set<EntityId>();
    if (out.has(b.id)) throw Error(path + "：重复依赖");
    out.add(b.id);
    graph.set(a.id, out);
  }
  const done = new Set<EntityId>();
  for (const root of graph.keys()) {
    const active = new Set<EntityId>(),
      stack = [root];
    while (stack.length) {
      const id = stack.at(-1)!;
      if (done.has(id)) {
        stack.pop();
        continue;
      }
      if (active.delete(id)) {
        done.add(id);
        stack.pop();
        continue;
      }
      active.add(id);
      for (const child of graph.get(id) ?? []) {
        if (active.has(child))
          throw Error(
            "前置依赖环：" +
              [...active, child].map((x) => byId.get(x)!.title).join(" → "),
          );
        if (!done.has(child)) stack.push(child);
      }
    }
  }
}
