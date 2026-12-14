import { z } from "zod";
import { categoryDtoSchema, categoryTemplateSchema } from "./category";
import { projectDtoSchema, editableStatusSchema } from "./project";
import {
  entityFields,
  entityIdSchema as id,
  workspaceIdSchema,
  decimalValueSchema as decimal,
  utcInstantSchema as time,
  businessDateSchema,
  durationSecondsSchema as seconds,
} from "./scalars";

const projectFields = { ...entityFields, projectId: id };
const context = {
  ...entityFields,
  projectId: id.nullable(),
  nodeId: id.nullable(),
};
const note = z.string().nullable();
const config = z.record(z.string(), z.json());
import {
  legacyNode,
  taskDtoSchema,
  occurrenceDtoSchema,
  upgradeTasks,
  indexTasks,
} from "./task";
const metric = z.strictObject({
  ...projectFields,
  name: z.string().trim().min(1).max(100),
  unit: z.string().trim().min(1).max(30),
  metricType: z.enum([
    "COUNT",
    "DURATION",
    "PERCENT",
    "TASK",
    "RATING",
    "SCORE",
    "MILESTONE",
    "CHAPTER",
  ]),
  targetValue: decimal
    .refine((v) => !v.startsWith("-") && /[1-9]/.test(v))
    .nullable(),
  aggregation: z.enum(["SUM", "LATEST", "AVERAGE", "MAX", "MIN"]),
  metricRole: z.enum(["COMPLETION", "INVESTMENT", "MASTERY", "CUSTOM"]),
  inputMode: z.enum(["MANUAL", "TASKS", "TIMER"]),
  isPrimary: z.boolean(),
  displayConfig: config,
});
const event = z
  .strictObject({
    ...projectFields,
    metricId: id,
    value: decimal,
    operation: z.enum(["ADD", "SET"]),
    note,
    occurredAt: time,
    sourceKey: z.string().min(1).max(160).nullable(),
  })
  .omit({ updatedAt: true });
const session = z
  .strictObject({
    ...context,
    startedAt: time,
    endedAt: time.nullable(),
    pausedAt: time.nullable(),
    durationSeconds: seconds,
    pausedSeconds: seconds,
    plannedSeconds: seconds.refine((v) => v > 0).nullable(),
    timerMode: z.enum(["STOPWATCH", "COUNTDOWN", "POMODORO"]),
    phase: z.enum(["FOCUS", "BREAK"]),
    status: z.enum(["RUNNING", "PAUSED", "COMPLETED", "INTERRUPTED"]),
    note,
    intervals: z
      .array(z.strictObject({ start: time, end: time.nullable() }))
      .min(1),
  })
  .refine(
    (s) => {
      const running = s.status === "RUNNING",
        paused = s.status === "PAUSED";
      if (
        (s.timerMode === "STOPWATCH") !== (s.plannedSeconds === null) ||
        (s.phase === "BREAK" && s.timerMode !== "POMODORO") ||
        paused !== !!s.pausedAt ||
        (!running && !paused) !== !!s.endedAt
      )
        return false;
      let last = s.startedAt,
        total = 0;
      if (s.intervals[0].start !== last) return false;
      for (const [i, { start, end }] of s.intervals.entries()) {
        if (
          start < last ||
          (end === null) !== (running && i === s.intervals.length - 1)
        )
          return false;
        if (end) {
          if (end < start) return false;
          last = end;
          total += Date.parse(end) - Date.parse(start);
        }
      }
      if (paused && last !== s.pausedAt) return false;
      if (!s.endedAt) return true;
      return (
        last <= s.endedAt &&
        Math.floor(total / 1000) === s.durationSeconds &&
        Math.floor((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000) ===
          s.durationSeconds + s.pausedSeconds
      );
    },
    { message: "计时状态、区间或时长不一致" },
  );
const log = z.strictObject({
  ...context,
  sessionId: id.nullable(),
  logDate: businessDateSchema,
  content: z.string(),
  learnedContent: note,
  blockers: note,
  nextStep: note,
});
const oldTables = z.strictObject({
  categories: z.array(categoryDtoSchema),
  projects: z.array(projectDtoSchema),
  nodes: z.array(legacyNode),
  metrics: z.array(metric),
  events: z.array(event),
  sessions: z.array(session),
  logs: z.array(log),
});
const tables = oldTables.extend({
  nodes: z.array(taskDtoSchema),
  occurrences: z.array(occurrenceDtoSchema),
});
export const backupTables = tables.keyof().options;
const schema = z.strictObject({
  formatVersion: z.literal(2),
  workspaceId: workspaceIdSchema,
  exportedAt: time,
  counts: z.record(tables.keyof(), z.int().nonnegative()),
  data: tables,
});
const legacy = schema.extend({
  formatVersion: z.literal(1),
  data: oldTables,
  counts: z.record(oldTables.keyof(), z.int().nonnegative()),
});
export type Backup = z.output<typeof schema>;
export class BackupError extends Error {}
function requireValid(
  ok: unknown,
  path: string,
  message = "引用无效或不在同一项目",
): asserts ok {
  if (!ok) throw new BackupError(path + "：" + message);
}
export function validateBackup(input: unknown): Backup {
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion !== 1 &&
    input.formatVersion !== 2
  )
    throw new BackupError(
      "formatVersion：当前支持 v1 和 v2，请保留原件并使用支持该版本的应用。",
    );
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion === 1
  ) {
    const old = legacy.safeParse(input);
    if (!old.success)
      throw new BackupError(
        old.error.issues[0].path.join(".") + "：旧版字段错误",
      );
    const b = old.data;
    try {
      input = {
        ...b,
        formatVersion: 2,
        data: { ...b.data, nodes: upgradeTasks(b.data.nodes), occurrences: [] },
        counts: { ...b.counts, occurrences: 0 },
      };
    } catch (e) {
      throw new BackupError(String(e));
    }
  }
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new BackupError(
      (issue.path.join(".") || "JSON") + "：字段缺失或格式错误。",
    );
  }
  const { data: d, counts, workspaceId } = result.data;
  const ids = new Set<string>();
  for (const key of backupTables) {
    requireValid(counts[key] === d[key].length, "counts." + key, "数量不符");
    for (const [i, row] of d[key].entries()) {
      requireValid(
        row.workspaceId === workspaceId,
        key + "." + i + ".workspaceId",
        "混用空间",
      );
      requireValid(!ids.has(row.id), key + "." + i + ".id", "重复 ID");
      ids.add(row.id);
    }
  }
  const categories = new Map(d.categories.map((c) => [c.id, c]));
  const slugs = new Set<string>();
  d.categories.forEach((c, i) => {
    requireValid(!slugs.has(c.slug), "categories." + i + ".slug", "重复类别");
    slugs.add(c.slug);
  });
  const projects = new Set(d.projects.map((p) => p.id));
  d.projects.forEach((p, i) => {
    if ("template" in p.settings)
      requireValid(
        categoryTemplateSchema.safeParse(p.settings.template).success,
        "projects." + i + ".settings.template",
        "模板快照无效",
      );
    if ("statusBeforeArchive" in p.settings)
      requireValid(
        editableStatusSchema.safeParse(p.settings.statusBeforeArchive).success,
        "projects." + i + ".settings.statusBeforeArchive",
        "归档前状态无效",
      );
    requireValid(categories.has(p.categoryId), "projects." + i + ".categoryId");
    requireValid(
      !p.startDate || !p.targetDate || p.startDate <= p.targetDate,
      "projects." + i + ".targetDate",
      "日期倒置",
    );
  });
  const nodes = new Map(d.nodes.map((n) => [n.id, n]));
  d.nodes.forEach((n, i) => {
    const path = "nodes." + i;
    requireValid(projects.has(n.projectId), path + ".projectId");
    requireValid(
      (n.status === "DONE") === !!n.completedAt,
      path + ".completedAt",
      "完成状态不一致",
    );
  });
  let tree;
  try {
    tree = indexTasks(d.nodes);
  } catch (e) {
    throw new BackupError(String(e));
  }
  const executions = new Map(d.occurrences.map((o) => [o.taskId, o]));
  requireValid(
    executions.size === d.occurrences.length,
    "occurrences",
    "一次性执行重复",
  );
  for (const [i, o] of d.occurrences.entries()) {
    const t = nodes.get(o.taskId);
    requireValid(
      t && t.projectId === o.projectId && t.executionMode === "ONCE",
      "occurrences." + i + ".taskId",
    );
    const last = o.history.at(-1)!;
    requireValid(
      t.completedAt === (last.reopenedAt ? null : last.completedAt),
      "occurrences." + i,
      "执行状态与任务不一致",
    );
  }
  for (const [i, t] of d.nodes.entries()) {
    const children = tree.active(t.id);
    const ready =
      children.length > 0 && children.every((c) => c.status === "DONE");
    const path = "nodes." + i;
    if (children.length && t.status === "DONE")
      requireValid(
        executions.get(t.id)?.history.at(-1)?.mode === "PARENT_CONFIRMATION",
        path + ".status",
        "缺少父任务确认记录",
      );
    requireValid(
      t.completionMode ===
        (children.length ? "PARENT_CONFIRMATION" : t.leafMode),
      path + ".completionMode",
    );
    requireValid(
      (t.status === "AWAITING_CONFIRMATION") ===
        (ready && t.status !== "DONE") &&
        !(children.length && !ready && t.status === "DONE"),
      path + ".status",
      "父任务状态不一致",
    );
    requireValid(
      !t.completedAt ||
        executions.has(t.id) ||
        t.completedAt === t.legacyCompletedAt,
      path + ".completedAt",
      "缺少执行历史",
    );
  }
  const primary = new Set<string>();
  const metrics = new Map(d.metrics.map((m) => [m.id, m]));
  d.metrics.forEach((m, i) => {
    requireValid(projects.has(m.projectId), "metrics." + i + ".projectId");
    if (m.isPrimary && !m.deletedAt) {
      requireValid(
        !primary.has(m.projectId),
        "metrics." + i + ".isPrimary",
        "主指标重复",
      );
      primary.add(m.projectId);
    }
  });
  const keys = new Set<string>();
  d.events.forEach((e, i) => {
    const m = metrics.get(e.metricId);
    requireValid(m?.projectId === e.projectId, "events." + i + ".metricId");
    requireValid(
      (m.aggregation === "SUM") === (e.operation === "ADD"),
      "events." + i + ".operation",
      "与聚合规则不符",
    );
    if (e.sourceKey) {
      const key = e.metricId + e.sourceKey;
      requireValid(!keys.has(key), "events." + i + ".sourceKey", "来源重复");
      keys.add(key);
    } else
      requireValid(
        m.inputMode === "MANUAL",
        "events." + i + ".sourceKey",
        "缺少自动来源",
      );
  });
  for (const key of ["sessions", "logs"] as const) {
    for (const [i, row] of d[key].entries()) {
      if (row.projectId)
        requireValid(projects.has(row.projectId), key + "." + i + ".projectId");
      if (row.nodeId)
        requireValid(
          nodes.get(row.nodeId)?.projectId === row.projectId,
          key + "." + i + ".nodeId",
        );
    }
  }
  const sessions = new Map(d.sessions.map((s) => [s.id, s]));
  d.logs.forEach((l, i) => {
    if (!l.sessionId) return;
    const s = sessions.get(l.sessionId);
    requireValid(
      s && s.projectId === l.projectId && s.nodeId === l.nodeId,
      "logs." + i + ".sessionId",
    );
  });
  return result.data;
}
