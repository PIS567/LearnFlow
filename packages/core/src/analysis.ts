import { businessDateSchema, entityIdSchema } from "@learnflow/schemas";
import type {
  BusinessDate,
  EntityId,
  WorkspaceId,
} from "@learnflow/shared-types";
import type { ProjectStorage, ProjectTransaction } from "@learnflow/storage";
import { budgetFor } from "./budget";
import { addDays, dayDistance, monthEnd, monthStart, weekStart } from "./dates";
import { goalOverview } from "./goals";
import { datedLearning } from "./planner";
import { summarize } from "./progress";
import { recurrenceDay, ruleAt } from "./recurring";
import { businessDay } from "./timer";
import type { Environment } from "./metrics";
export type AnalysisPeriod = "day" | "week" | "month";
export function analysisRange(value: string, period: AnalysisPeriod) {
  const date = businessDateSchema.parse(value);
  if (period === "day") return { start: date, end: date };
  if (period === "week") {
    const start = weekStart(date);
    return { start, end: addDays(start, 6) };
  }
  return { start: monthStart(date), end: monthEnd(date) };
}
type Filter = {
  projectId?: EntityId;
  categoryId?: EntityId;
  goalId?: EntityId;
};
export async function analyze(
  tx: ProjectTransaction,
  start: BusinessDate,
  end: BusinessDate,
  today: BusinessDate,
  filter: Filter = {},
) {
  const distance = dayDistance(start, end);
  if (distance < 0 || distance > 3660) throw Error("请选择有效的日期范围");
  const [
    goalData,
    events,
    logs,
    activities,
    templates,
    overrides,
    plans,
    rules,
    executions,
  ] = await Promise.all([
    goalOverview(tx),
    tx.all("events"),
    tx.all("logs"),
    datedLearning(tx),
    tx.all("budgetTemplates"),
    tx.all("budgetOverrides"),
    tx.all("planItems"),
    tx.all("recurrenceRules"),
    tx.all("recurringExecutions"),
  ]);
  const goalProjects = new Set(
    goalData.links
      .filter((l) => l.goalId === filter.goalId)
      .map((l) => l.projectId),
  );
  const projects = goalData.projects.filter(
    (p) =>
      (!filter.projectId || p.id === filter.projectId) &&
      (!filter.categoryId || p.categoryId === filter.categoryId) &&
      (!filter.goalId || goalProjects.has(p.id)),
  );
  const projectIds = new Set(projects.map((p) => p.id));
  const hasScope = !!(filter.projectId || filter.categoryId || filter.goalId);
  const visibleProject = (id: EntityId | null) =>
    id ? projectIds.has(id) : !hasScope;
  const inRange = (date: string) => date >= start && date <= end;
  const taskGroups = await Promise.all(
    projects.map(async (p) => ({
      project: p,
      tasks: await tx.tasks.includingHidden(p.id),
      occurrences: await tx.occurrences.includingHidden(p.id),
    })),
  );
  const tasks = new Map(
    taskGroups.flatMap((g) => g.tasks.map((t) => [t.id, t] as const)),
  );
  const labels = new Map(projects.map((p) => [p.id, p.title]));
  const completions = taskGroups.flatMap(({ project, occurrences }) =>
    occurrences.flatMap((o) => {
      const task = tasks.get(o.taskId);
      if (!task || task.deletedAt || task.nodeType === "STAGE") return [];
      return o.history.flatMap((entry) => {
        const date = businessDay(entry.completedAt);
        return inRange(date)
          ? [
              {
                date,
                id: task.id,
                name: task.title,
                projectId: project.id,
                occurredAt: entry.completedAt,
                reopened: !!entry.reopenedAt,
              },
            ]
          : [];
      });
    }),
  );
  const goals = goalData.goals.filter(
    (g) =>
      (!filter.goalId ||
        g.id === filter.goalId ||
        g.parentGoalId === filter.goalId) &&
      (!filter.categoryId || g.categoryId === filter.categoryId) &&
      (!filter.projectId ||
        goalData.links.some(
          (l) => l.goalId === g.id && l.projectId === filter.projectId,
        )),
  );
  const learning = activities.filter((a) => visibleProject(a.projectId));
  const rowPlans = plans.filter(
    (p) => projectIds.has(p.projectId) && inRange(p.date),
  );
  const liveExecutions = executions.filter(
    (e) => !e.deletedAt && projectIds.has(e.projectId),
  );
  const dueRules = new Map<EntityId, typeof rules>();
  for (const rule of rules) {
    const task = tasks.get(rule.taskId);
    if (
      !task ||
      task.deletedAt ||
      task.archivedAt ||
      task.executionMode !== "RECURRING"
    )
      continue;
    const group = dueRules.get(rule.taskId) ?? [];
    group.push(rule);
    dueRules.set(rule.taskId, group);
  }
  const days = Array.from({ length: distance + 1 }, (_, i) => {
    const date = addDays(start, i);
    const logged = learning
      .filter(
        (a) => a.slices.has(date) || (!a.durationSeconds && a.logDate === date),
      )
      .map((a) => ({
        id: a.id,
        name: a.title,
        content: a.content,
        projectId: a.projectId,
        seconds: a.slices.get(date) ?? 0,
        sourceSessionId: a.sourceSessionId,
      }));
    const dated = rowPlans.filter((p) => p.date === date);
    const scheduled = [...dueRules.entries()].flatMap(([id, group]) => {
      const rule = ruleAt(group, date);
      if (!rule) return [];
      const part = recurrenceDay(rule, date, group, liveExecutions);
      if (!part.scheduled) return [];
      return [
        {
          id,
          title: tasks.get(id)!.title,
          projectId: rule.projectId,
          ruleId: rule.id,
          ...part,
        },
      ];
    });
    return {
      date,
      budget: budgetFor(date, templates, overrides),
      actual: logged.reduce((n, a) => n + a.seconds, 0),
      planned: dated
        .filter((p) => p.status !== "CANCELLED")
        .reduce((n, p) => n + p.minutes, 0),
      activities: logged,
      plans: dated,
      completed: completions.filter((c) => c.date === date),
      execution: liveExecutions.filter((e) => e.creditDate === date),
      scheduled,
      deadlines: goals.filter((g) => g.dueDate === date),
      milestones: [...tasks.values()].filter(
        (t) =>
          !t.deletedAt &&
          !t.archivedAt &&
          t.nodeType === "MILESTONE" &&
          t.dueAt &&
          businessDay(t.dueAt) === date,
      ),
    };
  });
  const metricEvents = events.filter(
    (e) =>
      !e.deletedAt &&
      projectIds.has(e.projectId) &&
      inRange(businessDay(e.occurredAt)),
  );
  const outputs = goalData.metrics
    .filter((m) => projectIds.has(m.projectId))
    .map((metric) => {
      const source = metricEvents.filter((e) => e.metricId === metric.id);
      return {
        ...summarize(metric, source),
        source,
        project: labels.get(metric.projectId),
      };
    });
  const quality = logs
    .filter(
      (l) => !l.deletedAt && visibleProject(l.projectId) && inRange(l.logDate),
    )
    .sort(
      (a, b) =>
        a.logDate.localeCompare(b.logDate) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  const total = days.reduce((n, d) => n + d.actual, 0);
  const active = days.filter((d) => d.actual > 0).length;
  let streak = 0,
    longest = 0;
  for (const d of days) {
    streak = d.actual ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  const tracked = rowPlans.filter(
    (p) => p.date <= today && p.status !== "CANCELLED",
  );
  const done = tracked.filter((p) => p.status === "DONE").length;
  const delayed = tracked.filter(
    (p) =>
      p.status === "MOVED" ||
      p.status === "OVERDUE" ||
      (p.status === "PLANNED" && p.date < today),
  ).length;
  const goalProgress = goals.map((g) => ({
    ...g,
    history: goalData.history.filter(
      (h) => h.goalId === g.id && inRange(businessDay(h.createdAt)),
    ),
    projects: goalData.links
      .filter((l) => l.goalId === g.id)
      .flatMap((l) => {
        const p = goalData.projects.find((p) => p.id === l.projectId);
        const metric = goalData.metrics.find(
          (m) =>
            m.id === l.metricId ||
            (!l.metricId && m.isPrimary && m.projectId === l.projectId),
        );
        return p
          ? [
              {
                id: p.id,
                title: p.title,
                progress: metric
                  ? summarize(
                      metric,
                      events.filter((e) => e.metricId === metric.id),
                    )
                  : null,
              },
            ]
          : [];
      }),
  }));
  const goalCompleted = goals.filter(
    (g) => g.completedAt && inRange(businessDay(g.completedAt)),
  ).length;
  return {
    start,
    end,
    days,
    total,
    active,
    streak,
    longest,
    average: Math.round(total / days.length),
    taskCount: new Set(completions.map((c) => c.id)).size,
    outputs,
    quality,
    byProject: [
      ...new Map(learning.map((a) => [a.projectId, a.title])).entries(),
    ]
      .map(([id, name]) => ({
        id,
        name,
        seconds: days.reduce(
          (sum, d) =>
            sum +
            d.activities
              .filter((a) => a.projectId === id)
              .reduce((n, a) => n + a.seconds, 0),
          0,
        ),
      }))
      .filter((p) => p.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds),
    byCategory: goalData.categories
      .map((c) => ({
        id: c.id,
        name: c.name,
        seconds: days.reduce(
          (sum, d) =>
            sum +
            d.activities
              .filter(
                (a) =>
                  a.projectId &&
                  projects.some(
                    (p) => p.id === a.projectId && p.categoryId === c.id,
                  ),
              )
              .reduce((n, a) => n + a.seconds, 0),
          0,
        ),
      }))
      .filter((c) => c.seconds > 0),
    planned: days.reduce((n, d) => n + d.planned, 0),
    budgeted: days.some((d) => d.budget !== null)
      ? days.reduce((n, d) => n + (d.budget ?? 0), 0)
      : null,
    done,
    tracked: tracked.length,
    delayed,
    rate: tracked.length ? Math.round((done * 100) / tracked.length) : null,
    goals: goalProgress,
    goalCompleted,
    goalRate: goals.length
      ? Math.round(
          (goals.filter((g) => g.status === "DONE").length * 100) /
            goals.length,
        )
      : null,
    recurringCount: liveExecutions.filter((e) => inRange(e.creditDate)).length,
    projectOptions: goalData.projects,
    categoryOptions: goalData.categories,
  };
}
export class AnalysisService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read(
    raw: string,
    period: AnalysisPeriod,
    options: { project?: string; category?: string } = {},
  ) {
    const { start, end } = analysisRange(raw, period);
    const filter = {
      projectId: options.project
        ? entityIdSchema.parse(options.project)
        : undefined,
      categoryId: options.category
        ? entityIdSchema.parse(options.category)
        : undefined,
    };
    return this.db.transaction(this.space, (tx) =>
      analyze(tx, start, end, businessDay(this.env.now()), filter),
    );
  }
}
