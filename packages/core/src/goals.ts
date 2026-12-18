import {
  goalInput,
  goalProjectSchema,
  validGoalParent,
  type Goal,
  type GoalInput,
  type GoalHistory,
  type GoalProject,
} from "@learnflow/schemas";
import type { EntityId, WorkspaceId } from "@learnflow/shared-types";
import {
  StorageError,
  type ProjectStorage,
  type ProjectTransaction,
} from "@learnflow/storage";
import {
  goalRatio,
  goalWeightedPercent,
  sumGoalValues,
} from "../../progress-engine/src";
import { nextVersion, type Environment } from "./metrics";
import { summarize } from "./progress";

export async function goalOverview(tx: ProjectTransaction) {
  const [records, links, history, projects, metrics, events, categories] =
    await Promise.all([
      tx.all("goals"),
      tx.all("goalProjects"),
      tx.all("goalHistory"),
      tx.projects.list(),
      tx.all("metrics"),
      tx.all("events"),
      tx.categories.list(),
    ]);
  const goals = records.filter((g) => !g.deletedAt);
  const projectIds = new Set(projects.map((p) => p.id));
  const metricsById = new Map(
    metrics
      .filter((m) => !m.deletedAt && projectIds.has(m.projectId))
      .map((m) => [m.id, m]),
  );
  const metricProgress = new Map(
    metrics
      .filter((m) => metricsById.has(m.id))
      .map((m) => [
        m.id,
        summarize(
          m,
          events.filter((e) => e.metricId === m.id),
        ),
      ]),
  );
  const activeLinks = links.filter((l) => !l.deletedAt);
  type Progress = {
    percent: number | null;
    actual: string | null;
    unit: string;
    reason?: string;
  };
  const results = new Map<EntityId, Progress>();
  function calculate(g: Goal): Progress {
    const missing = (reason: string): Progress => ({
      percent: null,
      actual: null,
      unit: g.unit,
      reason,
    });
    switch (g.mode) {
      case "MANUAL":
        return {
          actual: g.currentValue,
          unit: g.unit,
          percent: goalRatio(g.currentValue, g.targetValue),
          reason: g.targetValue ? undefined : "请设置目标值",
        };
      case "METRIC": {
        const metric = g.metricId && metricProgress.get(g.metricId);
        if (
          !metric ||
          !activeLinks.some(
            (l) => l.goalId === g.id && l.projectId === metric.metric.projectId,
          )
        )
          return missing("请关联项目并选择可用指标");
        return {
          actual: metric.actual,
          unit: metric.metric.unit,
          percent: goalRatio(
            metric.actual,
            g.targetValue ?? metric.metric.targetValue,
          ),
          reason:
            metric.actual === null
              ? "指标尚无记录"
              : g.targetValue || metric.metric.targetValue
                ? undefined
                : "请设置目标值",
        };
      }
      case "PROJECTS": {
        const assigned = activeLinks.filter((l) => l.goalId === g.id);
        const sources = assigned.map(
          (l) => l.metricId && metricProgress.get(l.metricId),
        );
        if (
          !sources.length ||
          sources.some(
            (s, i) =>
              !s ||
              s.metric.projectId !== assigned[i].projectId ||
              s.metric.aggregation !== "SUM" ||
              s.metric.unit !== g.unit,
          )
        )
          return missing("请为每个关联项目选择同单位的累加指标");
        const actual = sumGoalValues(
          sources.flatMap((s) => (s && s.actual !== null ? [s.actual] : [])),
        );
        return {
          actual,
          unit: g.unit,
          percent: goalRatio(actual, g.targetValue),
          reason:
            actual === null
              ? "指标尚无记录"
              : g.targetValue
                ? undefined
                : "请设置目标值",
        };
      }
      case "CHILDREN": {
        const children = goals.filter(
          (child) => child.parentGoalId === g.id && !child.archivedAt,
        );
        const shares = children.flatMap((child) => {
          const p = results.get(child.id)?.percent;
          return p != null && child.weight
            ? [{ percent: p, weight: child.weight }]
            : [];
        });
        if (!shares.length || shares.length !== children.length)
          return missing("请配置所有子目标的进度与汇总权重");
        return { percent: goalWeightedPercent(shares), actual: null, unit: "" };
      }
    }
  }
  const levels = { MONTH: 0, QUARTER: 1, YEAR: 2 };
  for (const g of [...goals].sort(
    (a, b) => levels[a.periodType] - levels[b.periodType],
  ))
    results.set(g.id, calculate(g));
  return {
    goals: goals
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          a.dueDate.localeCompare(b.dueDate) ||
          a.id.localeCompare(b.id),
      )
      .map((g) => ({ ...g, progress: results.get(g.id)! })),
    links: activeLinks,
    history: history
      .filter((h) => !h.deletedAt)
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) ||
          (a.goalVersion === b.goalVersion
            ? a.id.localeCompare(b.id)
            : BigInt(a.goalVersion) < BigInt(b.goalVersion)
              ? 1
              : -1),
      ),
    projects,
    metrics: [...metricsById.values()],
    categories,
  };
}

export class GoalService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}

  read() {
    return this.db.transaction(this.space, goalOverview);
  }

  async save(id: EntityId, expected: string | null, raw: GoalInput) {
    const fields = goalInput.parse(raw);
    return this.db.transaction(this.space, async (tx) => {
      const rows = await tx.all("goals");
      const old = rows.find((g) => g.id === id);
      if (
        old &&
        !old.deletedAt &&
        expected === null &&
        Object.entries(fields).every(
          ([key, value]) => old[key as keyof Goal] === value,
        )
      )
        return old;
      if ((old?.version ?? null) !== expected)
        throw new StorageError("conflict");
      if (old?.deletedAt || old?.archivedAt) throw Error("请先恢复目标");
      const now = this.env.now();
      const goal: Goal = {
        id,
        workspaceId: this.space,
        createdAt: now,
        status: "ACTIVE",
        completedAt: null,
        archivedAt: null,
        deletedAt: null,
        ...old,
        ...fields,
        updatedAt: now,
        version: nextVersion(old?.version ?? "0"),
      };
      if (goal.categoryId && !(await tx.categories.get(goal.categoryId)))
        throw Error("类别不可用");
      if (
        goal.parentGoalId &&
        !validGoalParent(
          goal,
          rows.find((g) => g.id === goal.parentGoalId),
        )
      )
        throw Error("父目标须属于更长周期，并包含子目标的日期");
      if (
        rows.some(
          (g) =>
            !g.deletedAt && g.parentGoalId === id && !validGoalParent(g, goal),
        )
      )
        throw Error("请先调整超出新范围的子目标");
      if (goal.metricId) {
        const metric = (await tx.all("metrics")).find(
          (m) => m.id === goal.metricId && !m.deletedAt,
        );
        if (
          !metric ||
          !(await tx.projects.get(metric.projectId)) ||
          !(await tx.all("goalProjects")).some(
            (l) =>
              !l.deletedAt &&
              l.goalId === id &&
              l.projectId === metric.projectId,
          )
        )
          throw Error("请先关联该指标所在的项目");
      }
      await this.write(tx, goal, old ? "编辑" : "创建");
      return goal;
    });
  }

  change(
    id: EntityId,
    expected: string,
    action: "暂停" | "继续" | "完成" | "归档" | "恢复" | "删除",
  ) {
    return this.db.transaction(this.space, async (tx) => {
      const old = await this.current(tx, id, expected);
      if (old.archivedAt && action !== "恢复" && action !== "删除")
        throw Error("请先恢复目标");
      const now = this.env.now();
      const goal = {
        ...old,
        updatedAt: now,
        version: nextVersion(old.version),
      };
      if (action === "删除") {
        for (const child of await tx.all("goals")) {
          if (child.deletedAt || child.parentGoalId !== id) continue;
          await this.write(
            tx,
            {
              ...child,
              parentGoalId: null,
              updatedAt: now,
              version: nextVersion(child.version),
            },
            "父目标删除",
          );
        }
        for (const link of await tx.all("goalProjects"))
          if (!link.deletedAt && link.goalId === id)
            await tx.save("goalProjects", {
              ...link,
              deletedAt: now,
              updatedAt: now,
              version: nextVersion(link.version),
            });
        goal.deletedAt = now;
      }
      if (action === "归档") goal.archivedAt = now;
      if (action === "恢复") goal.archivedAt = null;
      if (action === "完成") {
        goal.status = "DONE";
        goal.completedAt = now;
      }
      if (action === "暂停" || action === "继续") {
        goal.status = action === "暂停" ? "PAUSED" : "ACTIVE";
        goal.completedAt = null;
      }
      await this.write(tx, goal, action);
    });
  }

  link(
    id: EntityId,
    expected: string,
    projectId: EntityId,
    metricId: EntityId | null,
    remove = false,
  ) {
    return this.db.transaction(this.space, async (tx) => {
      const goal = await this.current(tx, id, expected);
      if (goal.archivedAt) throw Error("请先恢复目标");
      const links = await tx.all("goalProjects");
      const old = links.find(
        (l) => l.goalId === id && l.projectId === projectId,
      );
      if (remove && (!old || old.deletedAt)) return;
      if (!remove) {
        if (!(await tx.projects.get(projectId))) throw Error("项目不可用");
        if (
          metricId &&
          !(await tx.all("metrics")).some(
            (m) =>
              !m.deletedAt && m.id === metricId && m.projectId === projectId,
          )
        )
          throw Error("请选择该项目的指标");
        if (old && !old.deletedAt && old.metricId === metricId) return;
      }
      const now = this.env.now();
      const row: GoalProject = goalProjectSchema.parse({
        id: old?.id ?? this.env.newId(),
        goalId: id,
        projectId,
        metricId: remove ? old?.metricId : metricId,
        workspaceId: this.space,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        deletedAt: remove ? now : null,
        version: nextVersion(old?.version ?? "0"),
      });
      await tx.save("goalProjects", row);
      const clear =
        remove &&
        goal.metricId &&
        (await tx.all("metrics")).some(
          (m) => m.id === goal.metricId && m.projectId === projectId,
        );
      await this.write(
        tx,
        {
          ...goal,
          metricId: clear ? null : goal.metricId,
          updatedAt: now,
          version: nextVersion(goal.version),
        },
        remove ? "解除关联" : "关联项目",
      );
    });
  }

  private async current(
    tx: ProjectTransaction,
    id: EntityId,
    expected: string,
  ) {
    const goal = (await tx.all("goals")).find(
      (g) => g.id === id && !g.deletedAt,
    );
    if (!goal || goal.version !== expected) throw new StorageError("conflict");
    return goal;
  }

  private async write(
    tx: ProjectTransaction,
    goal: Goal,
    action: GoalHistory["action"],
  ) {
    await tx.save("goals", goal);
    const progress = (await goalOverview(tx)).goals.find(
      (g) => g.id === goal.id,
    )?.progress;
    await tx.save("goalHistory", {
      id: this.env.newId(),
      workspaceId: this.space,
      goalId: goal.id,
      goalVersion: goal.version,
      action,
      actual: progress?.actual ?? null,
      percent: progress?.percent ?? null,
      unit: progress?.unit ?? goal.unit,
      createdAt: goal.updatedAt,
      updatedAt: goal.updatedAt,
      deletedAt: null,
      version: "1",
    });
  }
}
