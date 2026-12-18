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
  edgeSchema,
  checkEdges,
} from "./task";
export const metric = z.strictObject({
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
const v2Tables = oldTables.extend({
  nodes: z.array(taskDtoSchema),
  occurrences: z.array(occurrenceDtoSchema),
});
const v3Tables = v2Tables.extend({
  dependencies: z.array(edgeSchema),
  batches: z.array(
    z.strictObject({ ...projectFields, request: z.string().min(1) }),
  ),
});
export const activitySchema = z.strictObject({
  ...entityFields,
  projectId: id.nullable(),
  source: z.enum(["TIMER", "MANUAL"]),
  sourceSessionId: id.nullable(),
  logDate: businessDateSchema,
  startedAt: time.nullable(),
  endedAt: time.nullable(),
  durationSeconds: seconds,
  content: z.string(),
  memo: z.string(),
  eventId: id.nullable(),
});
export const allocationSchema = z.strictObject({
  ...projectFields,
  activityId: id,
  taskId: id,
  allocatedDurationSeconds: seconds,
});
export type Activity = z.output<typeof activitySchema>;
export type Allocation = z.output<typeof allocationSchema>;
export function legacyActivities(sessions: z.output<typeof session>[]) {
  const activities: Activity[] = [],
    allocations: Allocation[] = [];
  for (const s of sessions) {
    if (s.phase !== "FOCUS" || !s.endedAt || s.deletedAt) continue;
    // Deterministic UUIDs keep repeated imports stable. ID collisions fail validation.
    const mapped = (n: number) =>
      id.parse(
        s.id.slice(0, -1) + (parseInt(s.id.slice(-1), 16) ^ n).toString(16),
      );
    const meta = {
      version: "1",
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      workspaceId: s.workspaceId,
      deletedAt: null,
    };
    const activityId = mapped(1);
    activities.push({
      ...meta,
      id: activityId,
      source: "TIMER",
      sourceSessionId: s.id,
      projectId: s.projectId,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      durationSeconds: s.durationSeconds,
      logDate: businessDateSchema.parse(s.startedAt.slice(0, 10)),
      content: "专注学习",
      memo: s.note ?? "",
      eventId: null,
    });
    if (s.nodeId && s.projectId)
      allocations.push({
        ...meta,
        id: mapped(2),
        activityId,
        projectId: s.projectId,
        taskId: s.nodeId,
        allocatedDurationSeconds: s.durationSeconds,
      });
  }
  return { activities, allocations };
}
function upgradeActivities(
  data: z.output<typeof v4Tables>,
  counts: Record<string, number>,
) {
  const added = legacyActivities(data.sessions);
  return {
    data: { ...data, ...added },
    counts: {
      ...counts,
      activities: added.activities.length,
      allocations: added.allocations.length,
    },
  };
}
const v4Tables = v3Tables.extend({
  events: z.array(
    event.extend({
      nodeId: id.nullable().optional(),
      replacesId: id.optional(),
    }),
  ),
});
const mastery = z.number().int().min(1).max(5).nullable();
const journalSchema = log.extend({
  activityId: id.nullable().optional(),
  mastery: mastery.optional(),
});
const reviewSchema = z.strictObject({
  ...projectFields,
  occurrenceId: id,
  taskId: id,
  round: z.int().positive(),
  completedAt: time,
  result: z.string().trim().min(1),
  mastery,
  openQuestions: z.string(),
  nextStep: z.string(),
});
export const journalInput = journalSchema
  .pick({
    id: true,
    logDate: true,
    projectId: true,
    activityId: true,
    content: true,
    learnedContent: true,
    mastery: true,
    blockers: true,
    nextStep: true,
  })
  .extend({
    content: z.string().trim().min(1),
    version: z.string().optional(),
  });
export type JournalInput = z.input<typeof journalInput>;
export type Journal = z.output<typeof journalSchema>;
export type Review = z.output<typeof reviewSchema>;
const v5Tables = v4Tables.extend({
  activities: z.array(activitySchema),
  allocations: z.array(allocationSchema),
});
const v6Tables = v5Tables.extend({
  logs: z.array(journalSchema),
  reviews: z.array(reviewSchema),
});
import {
  goalSchema,
  goalProjectSchema,
  goalHistorySchema,
  validGoalParent,
} from "./goal";
import { recurrenceRule, recurringExecution } from "./recurrence";
import { budgetTemplate, budgetOverride, planItem } from "./planning";
import { reflectionSchema } from "./reflection";
const newTables = z.strictObject({
  goals: z.array(goalSchema),
  goalProjects: z.array(goalProjectSchema),
  goalHistory: z.array(goalHistorySchema),
  recurrenceRules: z.array(recurrenceRule),
  recurringExecutions: z.array(recurringExecution),
  budgetTemplates: z.array(budgetTemplate),
  budgetOverrides: z.array(budgetOverride),
  planItems: z.array(planItem),
  reflections: z.array(reflectionSchema),
});
export const tables = v6Tables.extend(newTables.shape);
export const backupTables = tables.keyof().options;
export const backupFormat = 7;
const schema = z.strictObject({
  formatVersion: z.literal(backupFormat),
  workspaceId: workspaceIdSchema,
  exportedAt: time,
  counts: z.record(tables.keyof(), z.int().nonnegative()),
  data: tables,
});
const v6 = schema.extend({
  formatVersion: z.literal(6),
  data: v6Tables,
  counts: z.record(v6Tables.keyof(), z.int().nonnegative()),
});
const v3 = schema.extend({
  formatVersion: z.literal(3),
  data: v3Tables,
  counts: z.record(v3Tables.keyof(), z.int().nonnegative()),
});
const v4 = schema.extend({
  formatVersion: z.literal(4),
  data: v4Tables,
  counts: z.record(v4Tables.keyof(), z.int().nonnegative()),
});
const v5 = schema.extend({
  formatVersion: z.literal(5),
  data: v5Tables,
  counts: z.record(v5Tables.keyof(), z.int().nonnegative()),
});
const v2 = schema.extend({
  formatVersion: z.literal(2),
  data: v2Tables,
  counts: z.record(v2Tables.keyof(), z.int().nonnegative()),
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
    input.formatVersion !== 2 &&
    input.formatVersion !== 3 &&
    input.formatVersion !== 4 &&
    input.formatVersion !== 5 &&
    input.formatVersion !== 6 &&
    input.formatVersion !== backupFormat
  )
    throw new BackupError(
      "formatVersion：当前支持 v1 至 v7，请保留原件并使用支持该版本的应用。",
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
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion === 2
  ) {
    const old = v2.safeParse(input);
    if (!old.success)
      throw new BackupError(
        old.error.issues[0].path.join(".") + "：v2 字段错误",
      );
    const b = old.data;
    input = {
      ...b,
      formatVersion: 3,
      data: { ...b.data, dependencies: [], batches: [] },
      counts: { ...b.counts, dependencies: 0, batches: 0 },
    };
  }
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion === 3
  ) {
    const parsed = v3.safeParse(input);
    if (!parsed.success)
      throw new BackupError(
        parsed.error.issues[0].path.join(".") + "：v3 字段错误",
      );
    const old = parsed.data;
    input = { ...old, formatVersion: 4 };
  }
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion === 4
  ) {
    const parsed = v4.safeParse(input);
    if (!parsed.success)
      throw new BackupError(
        parsed.error.issues[0].path.join(".") + "：v4 字段错误",
      );
    const old = parsed.data;
    input = {
      ...old,
      formatVersion: 5,
      ...upgradeActivities(old.data, old.counts),
    };
  }
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion === 5
  ) {
    const parsed = v5.safeParse(input);
    if (!parsed.success)
      throw new BackupError(
        parsed.error.issues[0].path.join(".") + "：v5 字段错误",
      );
    const old = parsed.data;
    input = {
      ...old,
      formatVersion: 6,
      data: { ...old.data, reviews: [] },
      counts: { ...old.counts, reviews: 0 },
    };
  }
  if (
    input &&
    typeof input === "object" &&
    "formatVersion" in input &&
    input.formatVersion === 6
  ) {
    const parsed = v6.safeParse(input);
    if (!parsed.success)
      throw new BackupError(
        parsed.error.issues[0].path.join(".") + "：v6 字段错误",
      );
    const keys = newTables.keyof().options;
    input = {
      ...parsed.data,
      formatVersion: backupFormat,
      data: {
        ...parsed.data.data,
        ...Object.fromEntries(keys.map((key) => [key, []])),
      },
      counts: {
        ...parsed.data.counts,
        ...Object.fromEntries(keys.map((key) => [key, 0])),
      },
    };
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
    checkEdges(d.nodes, d.dependencies);
    d.batches.forEach((x, i) =>
      requireValid(projects.has(x.projectId), "batches." + i),
    );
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
  const replaced = new Set<string>(),
    byEvent = new Map(d.events.map((e) => [e.id, e]));
  const keys = new Set<string>();
  d.events.forEach((e, i) => {
    const m = metrics.get(e.metricId);
    if (e.nodeId)
      requireValid(
        nodes.get(e.nodeId)?.projectId === e.projectId,
        "events." + i + ".nodeId",
      );
    if (e.replacesId) {
      const old = byEvent.get(e.replacesId);
      requireValid(
        old?.deletedAt &&
          old.metricId === e.metricId &&
          !replaced.has(old.id) &&
          old.id !== e.id,
        "events." + i + ".replacesId",
      );
      replaced.add(old.id);
    }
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
  const activities = new Map(d.activities.map((a) => [a.id, a])),
    sources = new Set<string>(),
    links = new Set<string>(),
    totals = new Map<string, number>();
  d.activities.forEach((a, i) => {
    const path = "activities." + i;
    if (a.projectId) requireValid(projects.has(a.projectId), path);
    if (a.eventId)
      requireValid(
        byEvent.get(a.eventId)?.projectId === a.projectId,
        path + ".eventId",
      );
    if (a.source === "TIMER") {
      const s = a.sourceSessionId && sessions.get(a.sourceSessionId);
      requireValid(
        s &&
          s.phase === "FOCUS" &&
          s.endedAt &&
          s.startedAt === a.startedAt &&
          s.endedAt === a.endedAt &&
          s.durationSeconds === a.durationSeconds &&
          s.projectId === a.projectId &&
          !sources.has(s.id),
        path + ".sourceSessionId",
      );
      sources.add(s.id);
    } else
      requireValid(
        !a.sourceSessionId &&
          ((!a.startedAt && !a.endedAt) ||
            (a.startedAt &&
              a.endedAt &&
              Date.parse(a.endedAt) - Date.parse(a.startedAt) ===
                a.durationSeconds * 1000)),
        path + ".durationSeconds",
      );
  });
  for (const s of d.sessions)
    if (!s.deletedAt && s.endedAt && s.phase === "FOCUS")
      requireValid(sources.has(s.id), "activities.sourceSessionId");
  d.allocations.forEach((r, i) => {
    const a = activities.get(r.activityId),
      path = "allocations." + i;
    requireValid(
      a &&
        a.projectId === r.projectId &&
        nodes.get(r.taskId)?.projectId === r.projectId,
      path,
    );
    if (r.deletedAt) return;
    const key = r.activityId + r.taskId,
      total = (totals.get(r.activityId) ?? 0) + r.allocatedDurationSeconds;
    requireValid(
      !links.has(key) && total <= a.durationSeconds,
      path + "：重复或超额分配",
    );
    links.add(key);
    totals.set(r.activityId, total);
  });
  for (const [i, r] of d.logs.entries()) {
    if (r.activityId) {
      const a = activities.get(r.activityId);
      requireValid(
        a &&
          a.projectId === r.projectId &&
          (!r.sessionId || a.sourceSessionId === r.sessionId) &&
          (!r.nodeId ||
            d.allocations.some(
              (part) => part.activityId === a.id && part.taskId === r.nodeId,
            )),
        "logs." + i + ".activityId",
      );
    }
  }
  const rounds = new Set<string>();
  for (const [i, r] of d.reviews.entries()) {
    const o = d.occurrences.find((o) => o.id === r.occurrenceId);
    const key = r.occurrenceId + "/" + r.round;
    requireValid(
      o &&
        o.projectId === r.projectId &&
        o.taskId === r.taskId &&
        o.history[r.round - 1]?.completedAt === r.completedAt &&
        !rounds.has(key),
      "reviews." + i,
    );
    rounds.add(key);
  }
  const goals = new Map(d.goals.map((g) => [g.id, g]));
  const goalLinks = new Set<string>(),
    historyKeys = new Set<string>();
  for (const g of d.goals) {
    requireValid(
      !g.categoryId || categories.has(g.categoryId),
      "goals.categoryId",
    );
    requireValid(
      !g.parentGoalId ||
        (g.deletedAt
          ? goals.has(g.parentGoalId)
          : validGoalParent(g, goals.get(g.parentGoalId))),
      "goals.parentGoalId",
      "父目标无效",
    );
    requireValid(
      !g.metricId ||
        d.metrics.some(
          (m) =>
            m.id === g.metricId &&
            d.goalProjects.some(
              (l) => l.goalId === g.id && l.projectId === m.projectId,
            ),
        ),
      "goals.metricId",
    );
  }
  for (const l of d.goalProjects) {
    const key = l.goalId + "/" + l.projectId;
    requireValid(
      goals.has(l.goalId) &&
        (l.deletedAt || !goals.get(l.goalId)?.deletedAt) &&
        projects.has(l.projectId) &&
        !goalLinks.has(key) &&
        (!l.metricId ||
          d.metrics.some(
            (m) => m.id === l.metricId && m.projectId === l.projectId,
          )),
      "goalProjects",
    );
    goalLinks.add(key);
  }
  for (const h of d.goalHistory) {
    const goal = goals.get(h.goalId),
      key = h.goalId + "/" + h.goalVersion;
    requireValid(
      goal &&
        BigInt(goal.version) >= BigInt(h.goalVersion) &&
        !historyKeys.has(key),
      "goalHistory",
    );
    historyKeys.add(key);
  }
  const rules = new Map(d.recurrenceRules.map((r) => [r.id, r]));
  const ruleKeys = new Set<string>(),
    executionKeys = new Set<string>();
  for (const r of d.recurrenceRules) {
    const key = r.taskId + "/" + r.effectiveOn;
    requireValid(
      nodes.get(r.taskId)?.projectId === r.projectId && !ruleKeys.has(key),
      "recurrenceRules",
    );
    ruleKeys.add(key);
  }
  for (const e of d.recurringExecutions) {
    const rule = rules.get(e.ruleId);
    const key = e.taskId + "/" + e.activityId;
    requireValid(
      rule &&
        rule.taskId === e.taskId &&
        rule.projectId === e.projectId &&
        rule.effectiveOn <= e.creditDate &&
        (!rule.endsOn || e.creditDate <= rule.endsOn) &&
        e.periodStart <= e.creditDate &&
        (!e.activityId ||
          (activities.get(e.activityId)?.projectId === e.projectId &&
            (e.deletedAt || !executionKeys.has(key)))),
      "recurringExecutions",
    );
    if (!e.deletedAt && e.activityId) executionKeys.add(key);
  }
  requireValid(
    new Set(d.budgetTemplates.map((r) => r.effectiveOn)).size ===
      d.budgetTemplates.length,
    "budgetTemplates",
  );
  requireValid(
    new Set(d.budgetOverrides.map((r) => r.date)).size ===
      d.budgetOverrides.length,
    "budgetOverrides",
  );
  const planIds = new Map(d.planItems.map((p) => [p.id, p])),
    slots = new Set<string>(),
    transfers = new Set<string>();
  for (const p of d.planItems) {
    const previous = p.movedFromId && planIds.get(p.movedFromId);
    const slot = p.date + "/" + p.position;
    requireValid(
      nodes.get(p.taskId)?.projectId === p.projectId &&
        !slots.has(slot) &&
        (!p.movedFromId ||
          (previous &&
            previous.status === "MOVED" &&
            previous.movedTo === p.date &&
            previous.taskId === p.taskId &&
            previous.date < p.date &&
            !transfers.has(previous.id))),
      "planItems",
    );
    slots.add(slot);
    if (p.movedFromId) transfers.add(p.movedFromId);
  }
  requireValid(
    d.planItems.every((p) => p.status !== "MOVED" || transfers.has(p.id)),
    "planItems.movedTo",
  );
  const activeTasks = d.planItems.filter(
    (p) => p.status !== "MOVED" && p.status !== "CANCELLED",
  );
  requireValid(
    new Set(activeTasks.map((p) => p.date + "/" + p.taskId)).size ===
      activeTasks.length,
    "planItems.taskId",
  );
  for (const r of d.reflections) {
    requireValid(
      (!r.projectId || projects.has(r.projectId)) &&
        (!r.goalId || goals.has(r.goalId)) &&
        r.snapshot.activityIds.every((key) => activities.has(key)) &&
        r.snapshot.taskIds.every((key) => nodes.has(key)) &&
        r.snapshot.planIds.every((key) => planIds.has(key)) &&
        r.snapshot.executionIds.every((key) =>
          d.recurringExecutions.some((e) => e.id === key),
        ) &&
        r.snapshot.projects.every((p) => projects.has(p.id)) &&
        r.snapshot.goals.every((g) => goals.has(g.id)) &&
        r.snapshot.metrics.every(
          (m) =>
            d.metrics.some(
              (x) => x.id === m.id && x.projectId === m.projectId,
            ) &&
            m.eventIds.every((key) =>
              d.events.some(
                (event) => event.id === key && event.metricId === m.id,
              ),
            ),
        ),
      "reflections",
    );
  }
  return result.data;
}

export type Metric = z.output<typeof metric>;
export const metricInput = metric
  .pick({
    name: true,
    unit: true,
    metricType: true,
    metricRole: true,
    aggregation: true,
    inputMode: true,
    targetValue: true,
    isPrimary: true,
  })
  .refine(
    (m) => {
      const tally = [
        "COUNT",
        "DURATION",
        "TASK",
        "MILESTONE",
        "CHAPTER",
      ].includes(m.metricType);
      if ((m.aggregation === "SUM") !== tally) return false;
      if (m.inputMode === "TASKS")
        return (
          ["TASK", "MILESTONE"].includes(m.metricType) &&
          m.metricRole === "COMPLETION"
        );
      if (m.inputMode === "TIMER")
        return (
          m.metricType === "DURATION" &&
          m.metricRole === "INVESTMENT" &&
          ["秒", "分钟"].includes(m.unit)
        );
      return (
        !["TASK", "MILESTONE"].includes(m.metricType) &&
        !(m.metricType === "DURATION" && m.metricRole === "MASTERY") &&
        !(
          m.metricType === "PERCENT" &&
          m.targetValue &&
          Number(m.targetValue) > 100
        )
      );
    },
    { message: "请检查指标类型、来源、单位和聚合方式" },
  );
export type MetricInput = z.input<typeof metricInput>;

export const eventInput = tables.shape.events.element.pick({
  id: true,
  metricId: true,
  value: true,
  occurredAt: true,
  operation: true,
  nodeId: true,
  sourceKey: true,
  note: true,
  replacesId: true,
});
export type EventInput = z.input<typeof eventInput>;
export type ProgressEvent = z.output<typeof tables.shape.events.element>;

export const quickInput = activitySchema
  .pick({
    id: true,
    projectId: true,
    logDate: true,
    durationSeconds: true,
    content: true,
    memo: true,
    startedAt: true,
    endedAt: true,
  })
  .extend({
    allocations: z.array(
      allocationSchema.pick({
        id: true,
        taskId: true,
        allocatedDurationSeconds: true,
      }),
    ),
    event: eventInput.optional(),
    metricVersion: z.string().optional(),
  })
  .refine((a) => a.content.trim() || a.durationSeconds > 0 || a.event, {
    message: "请填写内容或时长",
  });
export type QuickInput = z.input<typeof quickInput>;

export type Session = z.output<typeof session>;
export const timerInput = z
  .strictObject(session.shape)
  .pick({
    id: true,
    projectId: true,
    nodeId: true,
    timerMode: true,
    phase: true,
    plannedSeconds: true,
  })
  .refine(
    (s) =>
      (s.timerMode === "STOPWATCH") === (s.plannedSeconds === null) &&
      (!s.nodeId || s.projectId !== null) &&
      (s.phase !== "BREAK" || s.timerMode === "POMODORO"),
  );
export type TimerInput = z.input<typeof timerInput>;
