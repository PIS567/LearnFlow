import {
  businessDateSchema,
  recurrenceInput,
  type RecurrenceInput,
  type RecurrenceRule,
  type RecurringExecution,
} from "@learnflow/schemas";
import type {
  BusinessDate,
  EntityId,
  WorkspaceId,
} from "@learnflow/shared-types";
import {
  StorageError,
  type ProjectStorage,
  type ProjectTransaction,
} from "@learnflow/storage";
import { visibleTasks } from "./derived";
import {
  addDays,
  dateInZone,
  dayDistance,
  monthEnd,
  monthStart,
  weekday,
  weekStart,
} from "./dates";
import { nextVersion, type Environment } from "./metrics";

export function ruleAt(rules: RecurrenceRule[], day: string) {
  const latest = rules
    .filter((r) => r.effectiveOn <= day)
    .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn))[0];
  return latest && !latest.paused && (!latest.endsOn || day <= latest.endsOn)
    ? latest
    : undefined;
}
export function recurrenceWindow(rule: RecurrenceRule, day: BusinessDate) {
  const offset = dayDistance(rule.effectiveOn, day);
  if (offset < 0) throw Error("日期早于规则生效日");
  switch (rule.frequency) {
    case "DAILY":
      return { start: day, end: day };
    case "WEEKLY":
      return { start: weekStart(day), end: addDays(weekStart(day), 6) };
    case "MONTHLY":
      return { start: monthStart(day), end: monthEnd(day) };
    case "INTERVAL": {
      const start = addDays(
        rule.effectiveOn,
        Math.floor(offset / rule.interval) * rule.interval,
      );
      return { start, end: addDays(start, rule.interval - 1) };
    }
  }
}
function fixedDay(rule: RecurrenceRule, day: BusinessDate) {
  switch (rule.frequency) {
    case "DAILY":
      return true;
    case "WEEKLY":
      return rule.weekdays.includes(weekday(day));
    case "INTERVAL":
      return dayDistance(rule.effectiveOn, day) % rule.interval === 0;
    case "MONTHLY":
      return (
        Number(day.slice(-2)) ===
        Math.min(
          Number(rule.effectiveOn.slice(-2)),
          Number(monthEnd(day).slice(-2)),
        )
      );
  }
}
export function recurrenceDay(
  rule: RecurrenceRule,
  day: BusinessDate,
  rules: RecurrenceRule[],
  executions: RecurringExecution[],
) {
  const { start, end } = recurrenceWindow(rule, day);
  const entries = executions.filter(
    (e) =>
      !e.deletedAt &&
      e.ruleId === rule.id &&
      e.creditDate >= start &&
      e.creditDate <= end,
  );
  const scheduled = rule.mode === "FLEXIBLE" || fixedDay(rule, day);
  let target = rule.count;
  let overdue: BusinessDate | undefined;
  if (rule.mode === "FIXED") {
    target = 0;
    for (let date = start; date <= end; date = addDays(date, 1)) {
      if (ruleAt(rules, date)?.id !== rule.id || !fixedDay(rule, date))
        continue;
      target++;
      if (!overdue && date < day && !entries.some((e) => e.creditDate === date))
        overdue = date;
    }
  }
  const actual = entries.length;
  const completedSlots =
    rule.mode === "FIXED"
      ? new Set(entries.map((e) => e.creditDate)).size
      : actual;
  const due =
    scheduled &&
    (rule.mode === "FIXED"
      ? !entries.some((e) => e.creditDate === day)
      : actual < target);
  return {
    start,
    end,
    due,
    overdue,
    scheduled,
    actual,
    target,
    extra:
      rule.mode === "FIXED"
        ? actual - completedSlots
        : Math.max(0, actual - target),
    percent: target
      ? Math.min(100, Math.round((completedSlots * 100) / target))
      : null,
  };
}

export async function recurringTasks(tx: ProjectTransaction) {
  const [projects, rules, executions] = await Promise.all([
    tx.projects.list(),
    tx.all("recurrenceRules"),
    tx.all("recurringExecutions"),
  ]);
  const tasks = (
    await Promise.all(
      projects
        .filter((p) => p.status !== "ARCHIVED")
        .map(async (p) =>
          (await visibleTasks(tx, p.id))
            .filter((t) => t.executionMode === "RECURRING")
            .map((task) => ({ ...task, project: p.title })),
        ),
    )
  ).flat();
  return { tasks, rules, executions: executions.filter((e) => !e.deletedAt) };
}
export class RecurringService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read(rawDay: string) {
    const date = businessDateSchema.parse(rawDay);
    return this.db.transaction(this.space, async (tx) => {
      const state = await recurringTasks(tx);
      const [activities, allocations] = await Promise.all([
        tx.all("activities"),
        tx.all("allocations"),
      ]);
      return {
        ...state,
        items: state.tasks.map((task) => {
          const rules = state.rules.filter((r) => r.taskId === task.id);
          const newest = rules.sort((a, b) =>
            b.effectiveOn.localeCompare(a.effectiveOn),
          )[0];
          const rule = ruleAt(rules, date);
          const used = new Set(
            state.executions
              .filter((e) => e.taskId === task.id)
              .map((e) => e.activityId),
          );
          const linked = new Set(
            allocations
              .filter((a) => !a.deletedAt && a.taskId === task.id)
              .map((a) => a.activityId),
          );
          return {
            task,
            newest,
            rule,
            period: rule && recurrenceDay(rule, date, rules, state.executions),
            today: dateInZone(
              this.env.now(),
              rule?.timeZone ?? newest?.timeZone ?? "UTC",
            ),
            activities: rule
              ? activities
                  .filter(
                    (a) =>
                      !a.deletedAt &&
                      linked.has(a.id) &&
                      !used.has(a.id) &&
                      (a.endedAt
                        ? dateInZone(a.endedAt, rule.timeZone)
                        : a.logDate) >= date,
                  )
                  .sort((a, b) => b.logDate.localeCompare(a.logDate))
                  .slice(0, 30)
              : [],
            history: state.executions
              .filter((e) => e.taskId === task.id)
              .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
          };
        }),
      };
    });
  }
  setRule(
    id: EntityId,
    taskId: EntityId,
    expected: Pick<RecurrenceRule, "id" | "version"> | null,
    raw: RecurrenceInput,
  ) {
    const input = recurrenceInput.parse(raw);
    return this.db.transaction(this.space, async (tx) => {
      const state = await recurringTasks(tx);
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) throw Error("周期任务不可用");
      const rules = state.rules.filter((r) => r.taskId === taskId);
      if (
        rules.some(
          (r) =>
            r.id === id &&
            Object.entries(input).every(
              ([k, v]) =>
                JSON.stringify(r[k as keyof RecurrenceRule]) ===
                JSON.stringify(v),
            ),
        )
      )
        return;
      const latest = rules.sort((a, b) =>
        b.effectiveOn.localeCompare(a.effectiveOn),
      )[0];
      const now = this.env.now();
      const today = dateInZone(now, latest?.timeZone ?? input.timeZone);
      const planned = latest && latest.effectiveOn > today ? latest : undefined;
      if (
        (latest?.id ?? null) !== (expected?.id ?? null) ||
        latest?.version !== expected?.version
      )
        throw new StorageError("conflict");
      const previous = planned ? rules[1] : latest;
      if (
        latest &&
        (input.effectiveOn <= today ||
          input.effectiveOn <= dateInZone(now, input.timeZone) ||
          (previous && input.effectiveOn <= previous.effectiveOn))
      )
        throw Error("新规则须在当前本地日期及上一版生效日之后生效");
      await tx.save("recurrenceRules", {
        ...input,
        id: planned?.id ?? id,
        workspaceId: this.space,
        taskId,
        projectId: task.projectId,
        createdAt: planned?.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
        version: nextVersion(planned?.version ?? "0"),
      });
    });
  }
  record(
    id: EntityId,
    taskId: EntityId,
    rawDay: string,
    activityId: EntityId | null = null,
  ) {
    const creditDate = businessDateSchema.parse(rawDay);
    return this.db.transaction(this.space, async (tx) => {
      const state = await recurringTasks(tx);
      const existing = (await tx.all("recurringExecutions")).find(
        (e) => e.id === id,
      );
      if (existing) {
        if (
          existing.taskId === taskId &&
          existing.creditDate === creditDate &&
          existing.activityId === activityId
        )
          return existing;
        throw new StorageError("conflict");
      }
      const task = state.tasks.find((t) => t.id === taskId);
      const rules = state.rules.filter((r) => r.taskId === taskId);
      const rule = ruleAt(rules, creditDate);
      if (
        !task ||
        !rule ||
        (rule.mode === "FIXED" && !fixedDay(rule, creditDate))
      )
        throw Error("该日没有可记录的周期安排");
      const now = this.env.now();
      const activity =
        activityId &&
        (await tx.all("activities")).find(
          (a) =>
            a.id === activityId &&
            !a.deletedAt &&
            a.projectId === task.projectId,
        );
      if (
        activityId &&
        (!activity ||
          !(await tx.all("allocations")).some(
            (a) =>
              !a.deletedAt &&
              a.activityId === activityId &&
              a.taskId === taskId,
          ))
      )
        throw Error("请关联该任务的学习活动");
      const occurredAt = activity && activity.endedAt ? activity.endedAt : now;
      if (
        creditDate > dateInZone(occurredAt, rule.timeZone) ||
        (activity && !activity.endedAt && creditDate > activity.logDate)
      )
        throw Error("执行日期不能早于计入日期");
      if (
        activityId &&
        state.executions.some(
          (e) => e.activityId === activityId && e.taskId === taskId,
        )
      )
        throw Error("该学习活动已计入周期任务");
      const execution: RecurringExecution = {
        id,
        workspaceId: this.space,
        taskId,
        projectId: task.projectId,
        ruleId: rule.id,
        creditDate,
        periodStart: recurrenceWindow(rule, creditDate).start,
        occurredAt,
        activityId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: "1",
      };
      await tx.save("recurringExecutions", execution);
      return execution;
    });
  }
  withdraw(id: EntityId, expected: string) {
    return this.db.transaction(this.space, async (tx) => {
      const row = (await tx.all("recurringExecutions")).find(
        (e) => e.id === id,
      );
      if (!row || row.deletedAt) return;
      if (row.version !== expected) throw new StorageError("conflict");
      const now = this.env.now();
      await tx.save("recurringExecutions", {
        ...row,
        deletedAt: now,
        updatedAt: now,
        version: nextVersion(row.version),
      });
    });
  }
}
