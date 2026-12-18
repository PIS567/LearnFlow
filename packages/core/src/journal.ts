import {
  journalInput,
  type QuickInput,
  type JournalInput,
  type Journal,
  type Review,
} from "@learnflow/schemas";
import type { ProjectStorage } from "@learnflow/storage";
import type { WorkspaceId, EntityId } from "@learnflow/shared-types";
import { nextVersion, writable, type Environment } from "./metrics";
import { quick } from "./learning";
export class JournalService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  list(projectId?: EntityId) {
    return this.db.transaction(this.space, async (tx) => {
      const projects = new Map(
        (await tx.projects.list()).map((p) => [p.id, p]),
      );
      const visible = (p: EntityId | null) =>
        (!projectId || p === projectId) && (!p || projects.has(p));
      const logs = (await tx.all("logs"))
        .filter((x) => !x.deletedAt && visible(x.projectId))
        .sort(
          (a, b) =>
            b.logDate.localeCompare(a.logDate) ||
            b.createdAt.localeCompare(a.createdAt),
        );
      const reviews = (await tx.all("reviews"))
        .filter((x) => !x.deletedAt && visible(x.projectId))
        .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
      return { logs, reviews };
    });
  }
  save(input: JournalInput, activity?: QuickInput) {
    return this.db.transaction(this.space, async (tx) => {
      const fields = journalInput.parse(input);
      const { projectId, activityId } = fields;
      if (projectId) await writable(tx, projectId);
      if (activity && (!activityId || activity.id !== activityId))
        throw Error("活动不匹配");
      const a = activity
        ? await quick(tx, this.space, activity, this.env)
        : activityId
          ? (await tx.all("activities")).find(
              (r) => r.id === activityId && !r.deletedAt,
            )
          : null;
      if (activityId && (!a || a.projectId !== projectId))
        throw Error("任务或活动归属不匹配");
      const old = (await tx.all("logs")).find((l) => l.id === fields.id);
      if (
        old &&
        (old.deletedAt ||
          old.projectId !== projectId ||
          old.activityId !== activityId)
      )
        throw Error("记录归属冲突");
      const now = this.env.now();
      const row: Journal = {
        ...fields,
        workspaceId: this.space,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        version: nextVersion(old?.version ?? "0"),
        deletedAt: null,
        nodeId: old?.nodeId ?? null,
        sessionId: old?.sessionId ?? null,
      };
      if (
        old &&
        Object.keys(fields).every(
          (k) =>
            k === "version" ||
            old[k as keyof Journal] === row[k as keyof Journal],
        )
      )
        return old;
      if (old?.version !== fields.version)
        throw Error("记录已更改，请重新加载");
      await tx.save("logs", row);
      return row;
    });
  }
  remove(id: EntityId, version: string) {
    return this.db.transaction(this.space, async (tx) => {
      const old = (await tx.all("logs")).find((x) => x.id === id);
      if (!old || old.deletedAt) return;
      if (old.projectId) await writable(tx, old.projectId);
      if (old.version !== version) throw Error("记录已更改，请重新加载");
      const now = this.env.now();
      await tx.save("logs", {
        ...old,
        deletedAt: now,
        updatedAt: now,
        version: nextVersion(old.version),
      });
    });
  }
  review(
    projectId: EntityId,
    taskId: EntityId,
    completedAt: string,
    fields: Pick<
      Review,
      "id" | "result" | "mastery" | "openQuestions" | "nextStep"
    >,
  ) {
    return this.db.transaction(this.space, async (tx) => {
      await writable(tx, projectId);
      const task = (await tx.tasks.includingHidden(projectId)).find(
        (t) => t.id === taskId,
      );
      const o = (await tx.occurrences.includingHidden(projectId)).find(
        (r) => r.taskId === taskId,
      );
      const last = o?.history.at(-1);
      if (
        !o ||
        !last ||
        last.reopenedAt ||
        task?.status !== "DONE" ||
        last.completedAt !== completedAt
      )
        throw Error("任务完成轮次已变化");
      const prior = (await tx.all("reviews")).find(
        (r) => r.occurrenceId === o.id && r.round === o.history.length,
      );
      if (prior) {
        if (
          prior.id === fields.id &&
          prior.result === fields.result &&
          prior.mastery === fields.mastery &&
          prior.openQuestions === fields.openQuestions &&
          prior.nextStep === fields.nextStep
        )
          return;
        throw Error("本轮已总结，可以在学习记录中查看");
      }
      const now = this.env.now();
      await tx.save("reviews", {
        ...fields,
        projectId,
        taskId,
        occurrenceId: o.id,
        round: o.history.length,
        completedAt: last.completedAt,
        workspaceId: this.space,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: "1",
      });
    });
  }
}
