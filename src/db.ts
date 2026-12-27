import Dexie, { type Table } from "dexie";
import type {
  BackupPayload,
  FocusSession,
  ParsedAiPlan,
  ProgressLog,
  Project,
  Task,
} from "./types";

class LearnFlowDB extends Dexie {
  projects!: Table<Project, string>;
  tasks!: Table<Task, string>;
  progressLogs!: Table<ProgressLog, string>;
  focusSessions!: Table<FocusSession, string>;

  constructor() {
    super("learnflow-lite-v1");
    this.version(1).stores({
      projects: "id, status, updatedAt",
      tasks: "id, projectId, order",
      progressLogs: "id, projectId, createdAt",
      focusSessions: "id, projectId, endedAt",
    });
  }
}

export const db = new LearnFlowDB();

export function createId(): string {
  return crypto.randomUUID();
}

export async function loadAllData() {
  const [projects, tasks, progressLogs, focusSessions] = await Promise.all([
    db.projects.orderBy("updatedAt").reverse().toArray(),
    db.tasks.orderBy("order").toArray(),
    db.progressLogs.orderBy("createdAt").reverse().toArray(),
    db.focusSessions.orderBy("endedAt").reverse().toArray(),
  ]);
  return { projects, tasks, progressLogs, focusSessions };
}

export async function createProject(
  input: Omit<Project, "id" | "createdAt" | "updatedAt" | "mastery">,
): Promise<Project> {
  const now = Date.now();
  const project: Project = {
    ...input,
    id: createId(),
    mastery: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.projects.add(project);
  return project;
}

export async function updateProject(
  id: string,
  patch: Partial<Omit<Project, "id" | "createdAt">>,
): Promise<void> {
  await db.projects.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteProject(id: string): Promise<void> {
  await db.transaction(
    "rw",
    [db.projects, db.tasks, db.progressLogs, db.focusSessions],
    async () => {
      await db.projects.delete(id);
      await db.tasks.where("projectId").equals(id).delete();
      await db.progressLogs.where("projectId").equals(id).delete();
      // Preserve total focus statistics by detaching sessions instead of deleting them.
      await db.focusSessions
        .where("projectId")
        .equals(id)
        .modify({ projectId: null, taskId: null });
    },
  );
}

export async function addTask(
  projectId: string,
  title: string,
  stage = "",
): Promise<Task> {
  const existing = await db.tasks
    .where("projectId")
    .equals(projectId)
    .toArray();
  const maxOrder = existing.reduce((max, t) => Math.max(max, t.order), -1);
  const now = Date.now();
  const task: Task = {
    id: createId(),
    projectId,
    title: title.trim(),
    stage: stage.trim(),
    done: false,
    doneAt: null,
    order: maxOrder + 1,
    createdAt: now,
  };
  await db.transaction("rw", [db.tasks, db.projects], async () => {
    await db.tasks.add(task);
    await db.projects.update(projectId, { updatedAt: now });
  });
  return task;
}

export async function toggleTask(task: Task): Promise<Task> {
  const done = !task.done;
  const now = Date.now();
  const updated: Task = {
    ...task,
    done,
    doneAt: done ? now : null,
  };
  await db.transaction("rw", [db.tasks, db.projects], async () => {
    await db.tasks.put(updated);
    await db.projects.update(task.projectId, { updatedAt: now });
  });
  return updated;
}

export async function deleteTask(task: Task): Promise<void> {
  await db.transaction("rw", [db.tasks, db.focusSessions], async () => {
    await db.tasks.delete(task.id);
    await db.focusSessions
      .filter((s) => s.taskId === task.id)
      .modify({ taskId: null });
  });
}

export async function addProgressLog(
  projectId: string,
  value: number | null,
  note: string,
): Promise<ProgressLog> {
  const now = Date.now();
  const log: ProgressLog = {
    id: createId(),
    projectId,
    value: value !== null && Number.isFinite(value) ? value : null,
    note: note.trim(),
    createdAt: now,
  };
  await db.transaction("rw", [db.progressLogs, db.projects], async () => {
    await db.progressLogs.add(log);
    await db.projects.update(projectId, { updatedAt: now });
  });
  return log;
}

export async function deleteProgressLog(id: string): Promise<void> {
  await db.progressLogs.delete(id);
}

export async function addFocusSession(
  input: Omit<FocusSession, "id">,
): Promise<FocusSession> {
  const session: FocusSession = {
    ...input,
    id: createId(),
  };
  await db.transaction("rw", [db.focusSessions, db.projects], async () => {
    await db.focusSessions.add(session);
    if (session.projectId) {
      await db.projects.update(session.projectId, {
        updatedAt: session.endedAt,
      });
    }
  });
  return session;
}

export async function importAiPlan(plan: ParsedAiPlan): Promise<Project> {
  const now = Date.now();
  const project: Project = {
    id: createId(),
    title: plan.title,
    category: plan.category,
    goal: plan.goal,
    status: "ACTIVE",
    metricName: plan.metricName,
    metricUnit: plan.metricUnit,
    metricMode: plan.metricMode,
    metricTarget: plan.metricTarget,
    mastery: null,
    createdAt: now,
    updatedAt: now,
  };
  const tasks: Task[] = plan.tasks.map((item, index) => ({
    id: createId(),
    projectId: project.id,
    title: item.title,
    stage: item.stage,
    done: false,
    doneAt: null,
    order: index,
    createdAt: now + index,
  }));
  await db.transaction("rw", [db.projects, db.tasks], async () => {
    await db.projects.add(project);
    if (tasks.length > 0) await db.tasks.bulkAdd(tasks);
  });
  return project;
}

export async function exportBackup(): Promise<BackupPayload> {
  const [projects, tasks, progressLogs, focusSessions] = await Promise.all([
    db.projects.toArray(),
    db.tasks.toArray(),
    db.progressLogs.toArray(),
    db.focusSessions.toArray(),
  ]);
  return {
    app: "learnflow",
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { projects, tasks, progressLogs, focusSessions },
  };
}

export function parseBackup(text: string): BackupPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("备份文件不是有效的 JSON 格式。");
  }
  if (!raw || typeof raw !== "object") {
    throw new Error("备份文件格式不正确。");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.app !== "learnflow" || obj.version !== 1) {
    throw new Error(
      "不支持的备份文件版本，请选择 LearnFlow 导出的 JSON 备份。",
    );
  }
  const data = obj.data as Record<string, unknown> | undefined;
  if (
    !data ||
    !Array.isArray(data.projects) ||
    !Array.isArray(data.tasks) ||
    !Array.isArray(data.progressLogs) ||
    !Array.isArray(data.focusSessions)
  ) {
    throw new Error("备份文件缺少必要的数据字段。");
  }
  return {
    app: "learnflow",
    version: 1,
    exportedAt:
      typeof obj.exportedAt === "string"
        ? obj.exportedAt
        : new Date().toISOString(),
    data: {
      projects: data.projects as Project[],
      tasks: data.tasks as Task[],
      progressLogs: data.progressLogs as ProgressLog[],
      focusSessions: data.focusSessions as FocusSession[],
    },
  };
}

export async function restoreBackup(payload: BackupPayload): Promise<void> {
  await db.transaction(
    "rw",
    [db.projects, db.tasks, db.progressLogs, db.focusSessions],
    async () => {
      await db.projects.clear();
      await db.tasks.clear();
      await db.progressLogs.clear();
      await db.focusSessions.clear();
      if (payload.data.projects.length)
        await db.projects.bulkAdd(payload.data.projects);
      if (payload.data.tasks.length) await db.tasks.bulkAdd(payload.data.tasks);
      if (payload.data.progressLogs.length)
        await db.progressLogs.bulkAdd(payload.data.progressLogs);
      if (payload.data.focusSessions.length)
        await db.focusSessions.bulkAdd(payload.data.focusSessions);
    },
  );
}
