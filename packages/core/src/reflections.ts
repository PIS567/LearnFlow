import {
  reflectionScope,
  reflectionText,
  type ReflectionScope,
  type ReflectionText,
} from "@learnflow/schemas";
import type { EntityId, WorkspaceId } from "@learnflow/shared-types";
import { StorageError, type ProjectStorage } from "@learnflow/storage";
import { analyze, analysisRange } from "./analysis";
import { nextVersion, type Environment } from "./metrics";
import { businessDay } from "./timer";
export class ReflectionService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read() {
    return this.db.transaction(this.space, async (tx) => ({
      entries: (await tx.all("reflections"))
        .filter((r) => !r.deletedAt)
        .sort(
          (a, b) =>
            b.end.localeCompare(a.end) ||
            b.createdAt.localeCompare(a.createdAt) ||
            a.id.localeCompare(b.id),
        ),
      projects: await tx.projects.list(),
      goals: (await tx.all("goals")).filter((g) => !g.deletedAt),
    }));
  }
  create(id: EntityId, raw: ReflectionScope, rawText: ReflectionText) {
    const scope = reflectionScope.parse(raw),
      text = reflectionText.parse(rawText);
    return this.db.transaction(this.space, async (tx) => {
      const old = (await tx.all("reflections")).find((r) => r.id === id);
      if (old) {
        if (
          Object.entries(scope).every(
            ([k, v]) => old[k as keyof typeof scope] === v,
          ) &&
          Object.entries(text).every(
            ([k, v]) => old.text[k as keyof typeof text] === v,
          )
        )
          return old;
        throw new StorageError("conflict");
      }
      const now = this.env.now(),
        today = businessDay(now);
      const project = scope.projectId
        ? await tx.projects.get(scope.projectId)
        : null;
      const goal = scope.goalId
        ? (await tx.all("goals")).find(
            (g) => g.id === scope.goalId && !g.deletedAt,
          )
        : null;
      if ((scope.projectId && !project) || (scope.goalId && !goal))
        throw Error("复盘范围已失效");
      if (
        scope.kind === "day" ||
        scope.kind === "week" ||
        scope.kind === "month"
      ) {
        const range = analysisRange(scope.start, scope.kind);
        if (scope.start !== range.start || scope.end !== range.end)
          throw Error("开始和结束日期应对应完整的日、周或月");
      }
      if (scope.start > today) throw Error("复盘期间尚未开始");
      const source = await analyze(tx, scope.start, scope.end, today, {
        projectId: scope.projectId ?? undefined,
        goalId: scope.goalId ?? undefined,
      });
      const snapshot = {
        seconds: source.total,
        taskCount: source.taskCount,
        recurringCount: source.recurringCount,
        planned: source.planned,
        done: source.done,
        tracked: source.tracked,
        delayed: source.delayed,
        projects: source.byProject.flatMap((p) =>
          p.id ? [{ id: p.id, name: p.name ?? "", seconds: p.seconds }] : [],
        ),
        metrics: source.outputs.flatMap((s) =>
          s.actual !== null
            ? [
                {
                  id: s.metric.id,
                  name: s.metric.name,
                  value: s.actual,
                  unit: s.metric.unit,
                  projectId: s.metric.projectId,
                  eventIds: s.source.map((e) => e.id),
                },
              ]
            : [],
        ),
        goals: source.goals.map((g) => ({
          id: g.id,
          name: g.name,
          percent: g.progress.percent,
        })),
        activityIds: [
          ...new Set(source.days.flatMap((d) => d.activities.map((a) => a.id))),
        ],
        taskIds: [
          ...new Set(source.days.flatMap((d) => d.completed.map((a) => a.id))),
        ],
        executionIds: source.days.flatMap((d) => d.execution.map((e) => e.id)),
        planIds: source.days.flatMap((d) => d.plans.map((p) => p.id)),
      };
      const reflection = {
        ...scope,
        id,
        text,
        snapshot,
        scopeName: project?.title ?? goal?.name ?? null,
        workspaceId: this.space,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: "1",
      };
      await tx.save("reflections", reflection);
      return reflection;
    });
  }
  edit(id: EntityId, expected: string, raw: ReflectionText) {
    const text = reflectionText.parse(raw);
    return this.db.transaction(this.space, async (tx) => {
      const old = (await tx.all("reflections")).find(
        (r) => r.id === id && !r.deletedAt,
      );
      if (!old || old.version !== expected) throw new StorageError("conflict");
      await tx.save("reflections", {
        ...old,
        text,
        updatedAt: this.env.now(),
        version: nextVersion(old.version),
      });
    });
  }
}
