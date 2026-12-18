import type { ProjectTransaction } from "@learnflow/storage";
import type { EntityId } from "@learnflow/shared-types";
import { indexTasks } from "@learnflow/schemas";
import type { Environment } from "./metrics";
export async function visibleTasks(tx: ProjectTransaction, p: EntityId) {
  const tree = indexTasks(await tx.tasks.includingHidden(p));
  const rows = tree.active(null);
  for (const row of rows) rows.push(...tree.active(row.id));
  return rows;
}
// A revoked completion never revives its old event. Each new visibility cycle gets a new source revision.
export async function syncCompletions(
  tx: ProjectTransaction,
  p: EntityId,
  env: Environment,
) {
  const metrics = (await tx.all("metrics")).filter(
    (m) =>
      m.projectId === p &&
      !m.deletedAt &&
      m.inputMode === "TASKS" &&
      m.aggregation === "SUM" &&
      m.metricRole === "COMPLETION",
  );
  if (!metrics.length) return;
  const tasks = await visibleTasks(tx, p),
    events = await tx.all("events"),
    now = env.now();
  for (const m of metrics) {
    if (!["TASK", "MILESTONE"].includes(m.metricType)) continue;
    const completed = tasks.filter(
      (t) =>
        t.status === "DONE" &&
        t.nodeType === m.metricType &&
        !tasks.some((child) => child.parentId === t.id),
    );
    const history = events.filter(
      (e) =>
        e.metricId === m.id &&
        e.sourceKey?.startsWith("completion/") &&
        e.nodeId,
    );
    for (const e of history)
      if (!e.deletedAt && !completed.some((t) => t.id === e.nodeId))
        await tx.save("events", {
          ...e,
          deletedAt: now,
          version: String(BigInt(e.version) + 1n),
        });
    for (const task of completed) {
      const past = history.filter((e) => e.nodeId === task.id);
      if (past.some((e) => !e.deletedAt)) continue;
      await tx.save("events", {
        id: env.newId(),
        workspaceId: m.workspaceId,
        metricId: m.id,
        nodeId: task.id,
        projectId: p,
        operation: "ADD",
        value: decimalValueSchema.parse("1"),
        occurredAt: task.completedAt!,
        createdAt: now,
        deletedAt: null,
        note: null,
        sourceKey: "completion/" + task.id + "/" + past.length,
        version: "1",
      });
    }
  }
}
import { decimalValueSchema } from "@learnflow/schemas";
