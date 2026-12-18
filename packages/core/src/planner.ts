import {
  businessDateSchema,
  planFields,
  type PlanFields,
  type PlanItem,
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
import { activityDays, allocateDays } from "./activity-days";
import { budgetFor } from "./budget";
import { addDays, weekday } from "./dates";
import { visibleTasks } from "./derived";
import { history } from "./learning";
import { nextVersion, type Environment } from "./metrics";
import { recurrenceDay, ruleAt } from "./recurring";
import { businessDay } from "./timer";

export async function datedLearning(
  tx: ProjectTransaction,
  projectId?: EntityId,
) {
  const [activities, sessions] = await Promise.all([
    history(tx, projectId),
    tx.all("sessions"),
  ]);
  const bySession = new Map(
    sessions.filter((s) => !s.deletedAt).map((s) => [s.id, s]),
  );
  return activities.map((a) => ({
    ...a,
    slices: activityDays(
      a,
      a.sourceSessionId ? bySession.get(a.sourceSessionId) : undefined,
    ),
  }));
}
export async function eligibleTasks(tx: ProjectTransaction) {
  const [projects, edges] = await Promise.all([
    tx.projects.list(),
    tx.all("dependencies"),
  ]);
  return (
    await Promise.all(
      projects
        .filter((p) => p.status === "ACTIVE")
        .map(async (project) => {
          const rows = await visibleTasks(tx, project.id);
          const parents = new Set(rows.map((t) => t.parentId));
          const done = new Set(
            rows.filter((t) => t.status === "DONE").map((t) => t.id),
          );
          const blocked = new Set(
            edges
              .filter(
                (e) =>
                  !e.deletedAt &&
                  e.projectId === project.id &&
                  !done.has(e.prerequisiteNodeId),
              )
              .map((e) => e.nodeId),
          );
          return rows
            .filter(
              (t) =>
                t.status !== "DONE" &&
                t.nodeType !== "STAGE" &&
                !parents.has(t.id),
            )
            .map((task) => ({ task, project, blocked: blocked.has(task.id) }));
        }),
    )
  ).flat();
}

function includesPlan(item: PlanItem) {
  return item.status !== "CANCELLED" && item.status !== "MOVED";
}
export async function planOverview(tx: ProjectTransaction, date: BusinessDate) {
  const [
    plans,
    eligible,
    learning,
    templates,
    overrides,
    rules,
    executions,
    goals,
    links,
  ] = await Promise.all([
    tx.all("planItems"),
    eligibleTasks(tx),
    datedLearning(tx),
    tx.all("budgetTemplates"),
    tx.all("budgetOverrides"),
    tx.all("recurrenceRules"),
    tx.all("recurringExecutions"),
    tx.all("goals"),
    tx.all("goalProjects"),
  ]);
  const actual = learning.reduce(
    (sum, entry) => sum + (entry.slices.get(date) ?? 0),
    0,
  );
  const budget = budgetFor(date, templates, overrides);
  const items = plans
    .filter((p) => p.date === date)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const reserved = new Set(items.filter(includesPlan).map((p) => p.taskId));
  const planned = items
    .filter(includesPlan)
    .reduce((sum, p) => sum + p.minutes, 0);
  const taskSeconds = new Map<EntityId, number>();
  const activeGoals = new Map(
    goals
      .filter(
        (g) =>
          !g.deletedAt &&
          !g.archivedAt &&
          g.status === "ACTIVE" &&
          g.startDate <= date &&
          date <= g.dueDate,
      )
      .map((g) => [g.id, g]),
  );
  const recent = new Map<EntityId, number>();
  const recentDates = new Set<string>();
  for (const a of learning) {
    if (!a.durationSeconds) continue;
    if (a.projectId)
      for (const [day, seconds] of a.slices) {
        if (
          seconds &&
          day < date &&
          day >= addDays(date, -28) &&
          weekday(day) === weekday(date)
        ) {
          recentDates.add(day);
          recent.set(a.projectId, (recent.get(a.projectId) ?? 0) + seconds);
        }
      }
    for (const part of a.allocations) {
      const seconds =
        allocateDays(
          a.slices,
          part.allocatedDurationSeconds,
          a.durationSeconds,
        ).find((r) => r.date === date)?.seconds ?? 0;
      taskSeconds.set(
        part.taskId,
        (taskSeconds.get(part.taskId) ?? 0) + seconds,
      );
    }
  }
  const totalMinutes =
    [...recent.values()].reduce((sum, v) => sum + v, 0) /
    Math.max(1, recentDates.size) /
    60;
  const outstanding = items
    .filter((p) => p.status === "PLANNED" || p.status === "OVERDUE")
    .reduce(
      (sum, p) =>
        sum + Math.max(0, p.minutes * 60 - (taskSeconds.get(p.taskId) ?? 0)),
      0,
    );
  let remaining =
    budget === null
      ? Infinity
      : Math.max(0, budget - Math.ceil((actual + outstanding) / 60));
  const candidates = eligible.map((t) => {
    const assigned = links
      .flatMap((l) => {
        const goal =
          !l.deletedAt &&
          l.projectId === t.project.id &&
          activeGoals.get(l.goalId);
        return goal ? [goal] : [];
      })
      .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
    const history = rules.filter((r) => r.taskId === t.task.id);
    const rule = ruleAt(history, date);
    const recurrence = rule && recurrenceDay(rule, date, history, executions);
    const due = t.task.dueAt && businessDay(t.task.dueAt);
    const urgent = !!due && due <= addDays(date, 2);
    const preferred =
      !!rule &&
      (rule.mode === "FIXED" ||
        rule.weekdays.includes(weekday(date)) ||
        recurrence?.end === date);
    const minutes = Math.max(
      1,
      Math.min(
        1440,
        t.task.estimatedMinutes ||
          (totalMinutes
            ? Math.max(10, Math.min(45, Math.round(totalMinutes / 5) * 5))
            : 25),
      ),
    );
    return {
      ...t,
      assigned,
      rule,
      recurrence,
      due,
      urgent,
      preferred,
      minutes,
      habit: recent.get(t.project.id) ?? 0,
    };
  });
  const suggestions = candidates
    .filter(
      (c) =>
        !c.blocked &&
        !reserved.has(c.task.id) &&
        (c.task.executionMode === "ONCE" ||
          c.recurrence?.due ||
          c.recurrence?.overdue),
    )
    .sort(
      (a, b) =>
        Number(b.urgent) - Number(a.urgent) ||
        Number(b.preferred) - Number(a.preferred) ||
        (b.assigned[0]?.priority ?? -1) - (a.assigned[0]?.priority ?? -1) ||
        b.project.priority - a.project.priority ||
        b.task.priority - a.task.priority ||
        (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
        b.habit - a.habit ||
        a.task.id.localeCompare(b.task.id),
    )
    .flatMap((c) => {
      if (c.minutes > remaining) return [];
      remaining -= c.minutes;
      return [
        {
          ...c,
          reason:
            [
              c.urgent && "临近截止",
              c.recurrence?.overdue && "可补做 " + c.recurrence.overdue,
              c.recurrence?.due && "周期待完成",
              c.assigned[0] && "目标 " + c.assigned[0].name,
              c.habit > 0 && "近期同星期有学习记录",
            ]
              .filter(Boolean)
              .join(" · ") || "项目待学任务",
        },
      ];
    })
    .slice(0, 8);
  return {
    date,
    budget,
    actual,
    planned,
    suggestions,
    candidates,
    items: items.map((p) => ({
      ...p,
      actualSeconds: taskSeconds.get(p.taskId) ?? 0,
      canStart: eligible.some((e) => e.task.id === p.taskId && !e.blocked),
    })),
  };
}

export class PlannerService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read(raw: string) {
    const date = businessDateSchema.parse(raw);
    return this.db.transaction(this.space, (tx) => planOverview(tx, date));
  }
  confirm(
    rawDate: string,
    sources: { id: EntityId; taskId: EntityId; fields: PlanFields }[],
    source: "MANUAL" | "RECOMMENDED",
  ) {
    const date = businessDateSchema.parse(rawDate);
    return this.db.transaction(this.space, async (tx) => {
      const now = this.env.now();
      if (date < businessDay(now)) throw Error("请选择今日或未来日期");
      const state = await planOverview(tx, date);
      const current = await tx.all("planItems");
      let position = state.items.length
        ? Math.max(...state.items.map((p) => p.position)) + 1
        : 0;
      const occupied = new Set(
        state.items.filter(includesPlan).map((p) => p.taskId),
      );
      for (const input of sources) {
        const fields = planFields.parse(input.fields);
        const prior = current.find((p) => p.id === input.id);
        if (prior) {
          if (
            prior.date === date &&
            prior.taskId === input.taskId &&
            prior.source === source
          )
            continue;
          throw new StorageError("conflict");
        }
        const candidate = (
          source === "RECOMMENDED" ? state.suggestions : state.candidates
        ).find((c) => c.task.id === input.taskId);
        if (!candidate || candidate.blocked || occupied.has(input.taskId))
          throw Error("候选任务已变化，请刷新计划");
        occupied.add(input.taskId);
        await tx.save("planItems", {
          ...fields,
          id: input.id,
          workspaceId: this.space,
          date,
          taskId: input.taskId,
          projectId: candidate.project.id,
          title: candidate.task.title,
          position: position++,
          status: "PLANNED",
          source,
          movedFromId: null,
          movedTo: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          version: "1",
        });
      }
    });
  }
  edit(id: EntityId, expected: string, raw: PlanFields) {
    const fields = planFields.parse(raw);
    return this.update(id, expected, async (tx, item) => {
      if (item.status !== "PLANNED") throw Error("仅可编辑未结算计划");
      await tx.save("planItems", {
        ...item,
        ...fields,
        updatedAt: this.env.now(),
        version: nextVersion(item.version),
      });
    });
  }
  reorder(id: EntityId, expected: string, delta: -1 | 1) {
    return this.update(id, expected, async (tx, item, rows) => {
      const items = rows
        .filter((p) => p.date === item.date && p.status === "PLANNED")
        .sort((a, b) => a.position - b.position);
      const at = items.findIndex((p) => p.id === id);
      const another = items[at + delta];
      if (at < 0 || !another) return;
      const now = this.env.now();
      await tx.save("planItems", {
        ...another,
        position: item.position,
        updatedAt: now,
        version: nextVersion(another.version),
      });
      await tx.save("planItems", {
        ...item,
        position: another.position,
        updatedAt: now,
        version: nextVersion(item.version),
      });
    });
  }
  settle(
    id: EntityId,
    expected: string,
    status: "DONE" | "CANCELLED" | "MOVED" | "OVERDUE",
    destination?: string,
  ) {
    const target = destination ? businessDateSchema.parse(destination) : null;
    return this.update(
      id,
      expected,
      async (tx, item, rows) => {
        if (item.status === status && item.movedTo === target) return;
        if (item.status !== "PLANNED" && item.status !== "OVERDUE")
          throw Error("此项已结算");
        const now = this.env.now();
        const today = businessDay(now);
        if ((status === "DONE" || status === "OVERDUE") && item.date > today)
          throw Error("尚未到计划日期");
        if (status === "MOVED") {
          if (!target || target <= item.date || target < today)
            throw Error("请选择计划日之后且不早于今日的日期");
          if (
            rows.some(
              (p) =>
                p.date === target &&
                p.taskId === item.taskId &&
                includesPlan(p),
            )
          )
            throw Error("目标日期已安排同一个任务");
          const position =
            Math.max(
              -1,
              ...rows.filter((p) => p.date === target).map((p) => p.position),
            ) + 1;
          await tx.save("planItems", {
            ...item,
            id: this.env.newId(),
            date: target,
            position,
            status: "PLANNED",
            source: "MOVED",
            movedFromId: id,
            movedTo: null,
            createdAt: now,
            updatedAt: now,
            version: "1",
          });
        }
        await tx.save("planItems", {
          ...item,
          status,
          movedTo: status === "MOVED" ? target : null,
          updatedAt: now,
          version: nextVersion(item.version),
        });
      },
      status,
      target,
    );
  }
  private update(
    id: EntityId,
    version: string,
    change: (
      tx: ProjectTransaction,
      item: PlanItem,
      rows: PlanItem[],
    ) => Promise<void>,
    repeatStatus?: PlanItem["status"],
    repeatTarget?: BusinessDate | null,
  ) {
    return this.db.transaction(this.space, async (tx) => {
      const rows = await tx.all("planItems");
      const item = rows.find((p) => p.id === id);
      if (item && item.status === repeatStatus && item.movedTo === repeatTarget)
        return;
      if (!item || item.version !== version) throw new StorageError("conflict");
      await change(tx, item, rows);
    });
  }
}
