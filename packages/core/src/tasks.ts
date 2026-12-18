import type {
  EntityId,
  WorkspaceId,
  UtcInstant,
  LearningProject,
} from "@learnflow/shared-types";
import {
  indexTasks,
  checkEdges,
  batchSchema,
  type Batch,
  type Edge,
  taskCommandSchema,
  taskDtoSchema,
  type LearningTask,
  type TaskOccurrence,
  type TaskCommand,
} from "@learnflow/schemas";
import {
  StorageError,
  type ProjectStorage,
  type ProjectTransaction,
} from "@learnflow/storage";

export class TaskError extends Error {}
type Env = { now: () => UtcInstant; newId: () => EntityId };
type Tree = ReturnType<typeof indexTasks<LearningTask>>;
const compare = (a: LearningTask, b: LearningTask) =>
  a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
function inspect(tasks: LearningTask[]) {
  try {
    const tree = indexTasks(tasks);
    for (const group of tree.children.values()) group.sort(compare);
    return tree;
  } catch (e) {
    throw new TaskError((e as Error).message);
  }
}
function snapshot(
  project: LearningProject,
  tasks: LearningTask[],
  edges: Edge[],
) {
  return {
    projectId: project.id,
    projectVersion: project.version,
    versions: [...tasks, ...edges]
      .map((t) => [t.id, t.version] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  };
}
type Snapshot = ReturnType<typeof snapshot>;
export type TaskRow = LearningTask & {
  depth: number;
  position: number;
  childCount: number;
  blocked: string[];
  prerequisites: Edge[];
  history: TaskOccurrence["history"];
};
function view(
  project: LearningProject,
  tree: Tree,
  executions: Map<EntityId, TaskOccurrence>,
  edges: Edge[],
) {
  const rows: TaskRow[] = [],
    hidden: LearningTask[] = [];
  function visit(parentId: EntityId | null) {
    let position = 0;
    for (const task of tree.children.get(parentId) ?? []) {
      if (task.deletedAt || task.archivedAt) {
        hidden.push(task);
        continue;
      }
      rows.push({
        ...task,
        blocked: [],
        prerequisites: edges.filter(
          (e) => !e.deletedAt && e.nodeId === task.id,
        ),
        depth: tree.depths.get(task.id)!,
        position: ++position,
        childCount: tree.active(task.id).length,
        history: executions.get(task.id)?.history ?? [],
      });
      visit(task.id);
    }
  }
  visit(null);
  const visible = new Map(rows.map((r) => [r.id, r]));
  for (const row of rows)
    for (const edge of row.prerequisites) {
      const pre = visible.get(edge.prerequisiteNodeId);
      if (pre?.status !== "DONE")
        row.blocked.push(pre?.title ?? "前置任务已隐藏，请恢复或解除依赖");
    }
  return {
    rows,
    hidden,
    readOnly: project.status === "ARCHIVED",
    snapshot: snapshot(project, [...tree.byId.values()], edges),
  };
}
export type TaskView = ReturnType<typeof view>;
async function load(tx: ProjectTransaction, id: EntityId) {
  const project = await tx.projects.get(id);
  if (!project) throw new TaskError("项目已删除或不存在。");
  const tasks = await tx.tasks.includingHidden(id);
  const executions = await tx.occurrences.includingHidden(id);
  return {
    project,
    tasks,
    edges: (await tx.all("dependencies")).filter((e) => e.projectId === id),
    executions: new Map(executions.map((o) => [o.taskId, o])),
  };
}
export function targetReached(target: unknown, value: unknown) {
  return (
    typeof target === "number" &&
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= target
  );
}
function move(
  tree: Pick<Tree, "children">,
  task: LearningTask,
  parentId: EntityId | null,
  before: EntityId | null,
  visible: Set<EntityId>,
) {
  const group = (p: EntityId | null) =>
    (tree.children.get(p) ?? []).filter((t) => t !== task);
  const target = group(parentId);
  const index =
    before === null
      ? target.length
      : target.findIndex((t) => t.id === before && visible.has(t.id));
  if (index < 0) throw new TaskError("请选择同级的可见插入位置。");
  const number = (rows: LearningTask[]) =>
    rows.forEach((t, i) => {
      t.sortOrder = i;
    });
  if (task.parentId !== parentId) number(group(task.parentId));
  target.splice(index, 0, task);
  task.parentId = parentId;
  number(target);
}
function verifyLeaf(
  task: LearningTask,
  command: Extract<
    ReturnType<typeof taskCommandSchema.parse>,
    { type: "complete" }
  >,
) {
  if (task.completionMode === "PARENT_CONFIRMATION")
    throw new TaskError("请先完成所有可见子任务，再确认父任务。");
  const { items, target } = task.completionCriteria;
  if (task.leafMode === "METRIC" && !targetReached(target, command.value))
    throw new TaskError("尚未达到目标。");
  if (
    task.leafMode === "CHECKLIST" &&
    (!Array.isArray(items) ||
      command.checked?.length !== items.length ||
      !command.checked.every(Boolean))
  )
    throw new TaskError("请逐项确认验收清单。");
}
export class TaskService {
  constructor(
    private storage: ProjectStorage,
    private space: WorkspaceId,
    private env: Env,
  ) {}
  read(projectId: EntityId) {
    return this.storage.transaction(this.space, async (tx) => {
      const { project, tasks, executions, edges } = await load(tx, projectId);
      return view(project, inspect(tasks), executions, edges);
    });
  }
  async preview(expected: Snapshot, input: Batch) {
    const cmd = batchSchema.parse(input);
    const proposed = await this.apply(expected, cmd, true);
    return { proposed, confirm: () => this.apply(expected, cmd) };
  }
  async apply(expected: Snapshot, input: TaskCommand | Batch, dryRun = false) {
    const parsed =
      input.type === "batch"
        ? batchSchema.safeParse(input)
        : taskCommandSchema.safeParse(input);
    if (!parsed.success)
      throw new TaskError("请检查任务名称、完成标准与输入范围。");
    const cmd = parsed.data;
    return this.storage.transaction(this.space, async (tx) => {
      const { project, tasks, executions, edges } = await load(
        tx,
        expected.projectId,
      );
      const request = JSON.stringify(cmd);
      if (cmd.type === "batch") {
        const prior = (await tx.all("batches")).find((b) => b.id === cmd.id);
        if (prior) {
          if (prior.projectId !== project.id || prior.request !== request)
            throw new StorageError("conflict");
          return view(project, inspect(tasks), executions, edges);
        }
      }
      const current = snapshot(project, tasks, edges);
      if (
        project.version !== expected.projectVersion ||
        current.versions.length !== expected.versions.length ||
        current.versions.some(
          ([id, v], i) =>
            expected.versions[i]?.[0] !== id || expected.versions[i]?.[1] !== v,
        )
      )
        throw new StorageError("conflict");
      if (project.status === "ARCHIVED") throw new TaskError("请先恢复项目。");
      const original = new Map(tasks.map((t) => [t.id, { ...t }]));
      const now = this.env.now();
      const old = inspect(tasks);
      const before = view(project, old, executions, edges);
      const visible = new Set(before.rows.map((t) => t.id));
      const changed = new Set<TaskOccurrence>();
      function newExecution(task: LearningTask, id: EntityId): TaskOccurrence {
        const occurrence: TaskOccurrence = {
          id,
          taskId: task.id,
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          version: 0n,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          history: [],
          periodStart: null,
          ruleVersion: null,
        };
        executions.set(task.id, occurrence);
        return occurrence;
      }
      const reopen = (
        task: LearningTask,
        to: "previous" | "TODO" | "IN_PROGRESS",
      ) => {
        const occurrence = executions.get(task.id);
        const latest = occurrence?.history.at(-1);
        const previous = latest?.previous;
        if (
          to === "previous" &&
          previous !== "TODO" &&
          previous !== "IN_PROGRESS"
        )
          throw new TaskError("无法恢复原状态，请选择回到待办。");
        if (occurrence && latest) {
          latest.reopenedAt = now;
          changed.add(occurrence);
        } else if (task.legacyCompletedAt) {
          const imported = newExecution(task, this.env.newId());
          imported.history.push({
            completedAt: task.legacyCompletedAt,
            previous: null,
            mode: null,
            reopenedAt: now,
          });
          task.legacyCompletedAt = null;
          changed.add(imported);
        }
        task.status =
          to === "previous" && previous === "IN_PROGRESS"
            ? "IN_PROGRESS"
            : to === "previous"
              ? "TODO"
              : to;
        task.completedAt = null;
      };
      if (
        (cmd.type === "create" || cmd.type === "move") &&
        cmd.parentId &&
        !visible.has(cmd.parentId)
      )
        throw new TaskError("目标父任务不可见或不在当前项目。");
      if (cmd.type === "batch") {
        const meta = {
          projectId: project.id,
          workspaceId: this.space,
          version: "1",
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        const ids = new Set(
          [...tasks, ...edges, ...executions.values()].map((t) => t.id),
        );
        for (const item of [cmd, ...cmd.create, ...cmd.link]) {
          if (ids.has(item.id)) throw new TaskError("重复 ID " + item.id);
          ids.add(item.id);
        }
        for (const item of cmd.create) visible.add(item.id);
        const nextOrder = new Map(
          [...old.children].map(([id, list]) => [
            id,
            (list.at(-1)?.sortOrder ?? -1) + 1,
          ]),
        );
        for (const [i, item] of cmd.create.entries()) {
          if (item.parentId && !visible.has(item.parentId))
            throw new TaskError("create." + i + ".parentId 不可见或跨项目");
          const sortOrder = nextOrder.get(item.parentId) ?? 0;
          nextOrder.set(item.parentId, sortOrder + 1);
          tasks.push({
            ...meta,
            ...item.fields,
            id: item.id,
            parentId: item.parentId,
            completionMode: item.fields.leafMode,
            status: "TODO",
            sortOrder,
            weight: "1",
            version: 1n,
            archivedAt: null,
            completedAt: null,
            legacyCompletedAt: null,
          });
        }
        const moved = new Set<EntityId>();
        for (const [i, m] of cmd.moves.entries()) {
          if (
            !visible.has(m.id) ||
            moved.has(m.id) ||
            (m.parentId && !visible.has(m.parentId))
          )
            throw new TaskError("moves." + i + " 任务重复或不可见");
          moved.add(m.id);
          // A swap can temporarily form a cycle. Validate the graph only after all moves.
          const children = new Map<EntityId | null, LearningTask[]>();
          for (const task of tasks) {
            const group = children.get(task.parentId) ?? [];
            group.push(task);
            children.set(task.parentId, group);
          }
          for (const group of children.values()) group.sort(compare);
          move(
            { children },
            tasks.find((task) => task.id === m.id)!,
            m.parentId,
            m.before,
            visible,
          );
        }
        for (const id of cmd.unlink) {
          const edge = edges.find((e) => e.id === id && !e.deletedAt);
          if (!edge) throw new TaskError("前置关系不存在");
          edge.deletedAt = edge.updatedAt = now;
          edge.version = String(BigInt(edge.version) + 1n);
        }
        for (const [i, e] of cmd.link.entries()) {
          if (!visible.has(e.nodeId) || !visible.has(e.prerequisiteNodeId))
            throw new TaskError("link." + i + " 端点不可见或跨项目");
          edges.push({ ...meta, ...e });
        }
      } else if (cmd.type === "create") {
        if (old.byId.has(cmd.id)) throw new StorageError("conflict");
        const siblings = old.children.get(cmd.parentId) ?? [];
        tasks.push({
          ...cmd.fields,
          id: cmd.id,
          projectId: project.id,
          workspaceId: this.space,
          parentId: cmd.parentId,
          completionMode: cmd.fields.leafMode,
          status: "TODO",
          sortOrder: (siblings.at(-1)?.sortOrder ?? -1) + 1,
          weight: "1",
          version: 1n,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          archivedAt: null,
          completedAt: null,
          legacyCompletedAt: null,
        });
      } else {
        const task = old.byId.get(cmd.id);
        if (
          !task ||
          (cmd.type === "restore"
            ? !before.hidden.some((t) => t.id === cmd.id)
            : !visible.has(cmd.id))
        )
          throw new TaskError("任务不可见，请重新加载。");
        const blocked = before.rows.find((r) => r.id === cmd.id)?.blocked;
        if (
          blocked?.length &&
          ["start", "complete", "confirmParent"].includes(cmd.type)
        )
          throw new TaskError("请先完成：" + blocked.join("、"));
        switch (cmd.type) {
          case "edit": {
            if (
              cmd.fields.executionMode &&
              task.executionMode !== cmd.fields.executionMode &&
              (task.status !== "TODO" ||
                executions.has(task.id) ||
                task.legacyCompletedAt)
            )
              throw new TaskError("已有学习进度，无法切换执行方式。");
            Object.assign(task, cmd.fields);
            if (
              !taskDtoSchema.safeParse({
                ...task,
                version: String(task.version),
              }).success
            )
              throw new TaskError("请检查完成标准和执行方式。");
            break;
          }
          case "move":
            move(old, task, cmd.parentId, cmd.before, visible);
            break;
          case "archive":
            task.archivedAt = now;
            break;
          case "delete":
            task.deletedAt = now;
            break;
          case "restore":
            task.archivedAt = task.deletedAt = null;
            break;
          case "start":
            if (
              task.status !== "TODO" ||
              task.executionMode !== "ONCE" ||
              task.completionMode === "PARENT_CONFIRMATION"
            )
              throw new TaskError("只能开始待办的一次性叶子任务。");
            task.status = "IN_PROGRESS";
            break;
          case "complete":
          case "confirmParent": {
            if (task.executionMode === "RECURRING")
              throw new TaskError("周期执行尚未开放。");
            if (task.status === "DONE") break;
            if (cmd.type === "confirmParent") {
              const children = old.active(task.id);
              if (
                task.status !== "AWAITING_CONFIRMATION" ||
                !children.length ||
                children.some((c) => c.status !== "DONE")
              )
                throw new TaskError("父任务尚未满足确认条件。");
            } else verifyLeaf(task, cmd);
            const occurrence =
              executions.get(task.id) ?? newExecution(task, this.env.newId());
            occurrence.history.push({
              previous: task.status,
              mode: task.completionMode,
              completedAt: now,
              reopenedAt: null,
            });
            changed.add(occurrence);
            task.status = "DONE";
            task.completedAt = now;
            break;
          }
          case "reopen":
            if (task.status !== "DONE") throw new TaskError("任务尚未完成。");
            if (old.active(task.id).length)
              throw new TaskError("请先重开具体子任务。");
            reopen(task, cmd.to);
            break;
        }
      }
      // Reindex the proposed tree before any writes, including all hidden branches.
      const tree = inspect(tasks);
      checkEdges(tasks, edges);
      for (const task of tree.bottomUp) {
        const kids = tree.active(task.id);
        task.completionMode = kids.length
          ? "PARENT_CONFIRMATION"
          : task.leafMode;
        // A previous confirmation cannot cover children added or restored since then.
        if (
          task.status === "DONE" &&
          kids.some((child) => {
            const prior = original.get(child.id);
            return (
              !prior ||
              prior.parentId !== task.id ||
              prior.archivedAt ||
              prior.deletedAt
            );
          })
        )
          reopen(task, "IN_PROGRESS");
        if (kids.length && kids.every((c) => c.status === "DONE")) {
          if (task.status !== "DONE") task.status = "AWAITING_CONFIRMATION";
        } else if (task.status === "AWAITING_CONFIRMATION")
          task.status = "IN_PROGRESS";
        else if (kids.length && task.status === "DONE")
          reopen(task, "IN_PROGRESS");
      }
      if (dryRun) return view(project, tree, executions, edges);
      for (const task of tasks) {
        const prior = original.get(task.id);
        if (prior) {
          if (
            (Object.keys(prior) as (keyof LearningTask)[]).every(
              (key) => prior[key] === task[key],
            )
          )
            continue;
          task.version++;
          task.updatedAt = now;
        }
        await tx.tasks.put(task, prior?.version ?? null);
      }
      for (const occurrence of changed) {
        const prior = occurrence.version;
        occurrence.version++;
        occurrence.updatedAt = now;
        await tx.occurrences.put(occurrence, prior || null);
      }
      if (cmd.type === "batch") {
        for (const edge of edges)
          if (
            cmd.link.some((e) => e.id === edge.id) ||
            cmd.unlink.includes(edge.id)
          )
            await tx.save("dependencies", edge);
        await tx.save("batches", {
          projectId: project.id,
          id: cmd.id,
          workspaceId: this.space,
          version: "1",
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          request,
        });
      }
      await syncCompletions(tx, project.id, this.env);
      return view(project, tree, executions, edges);
    });
  }
}

import { syncCompletions } from "./derived";
