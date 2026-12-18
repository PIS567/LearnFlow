import { expect, it } from "vitest";
import { LearningService } from "@learnflow/core";
import { MemoryProjectStorage } from "@learnflow/storage";
import { entityIdSchema } from "@learnflow/schemas";
import { project, space } from "../contracts/project-storage";
import { taskSetup } from "../contracts/task-storage";
const newId = () => entityIdSchema.parse(crypto.randomUUID());
it("allocates a single activity, rolls back all rows on over-allocation and preserves replay", async () => {
  const { db, add } = await taskSetup(new MemoryProjectStorage());
  const s = new LearningService(db, space, {
    newId,
    now: () => project.createdAt,
  });
  const allocations = [await add(), await add()].map((taskId) => ({
    id: newId(),
    taskId,
    allocatedDurationSeconds: 1800,
  }));
  const input = {
    id: newId(),
    projectId: project.id,
    logDate: "2026-12-16",
    content: "笔记",
    memo: "",
    durationSeconds: 3600,
    startedAt: null,
    endedAt: null,
    allocations,
  };
  await expect(s.save({ ...input, durationSeconds: 3599 })).rejects.toThrow(
    "超过",
  );
  expect(await s.list()).toEqual([]);
  await s.save(input);
  await s.save(input);
  expect(await s.list(project.id)).toEqual(await s.list());
  expect((await s.list())[0].allocations).toHaveLength(2);
  await expect(s.save({ ...input, content: "x" })).rejects.toThrow("冲突");
});

it("writes a single activity and feedback, protects context and retains round summaries", async () => {
  const { JournalService } = await import("@learnflow/core");
  const { db, add, complete, run } = await taskSetup(
    new MemoryProjectStorage(),
  );
  const task = await add(),
    p = project.id,
    env = { newId, now: () => project.createdAt };
  const s = new JournalService(db, space, env),
    ls = new LearningService(db, space, env);
  const activity = {
    id: newId(),
    projectId: p,
    logDate: "2026-12-16",
    content: "学习",
    memo: "",
    durationSeconds: 900,
    startedAt: null,
    endedAt: null,
    allocations: [],
  };
  const input = {
    id: newId(),
    projectId: p,
    activityId: activity.id,
    logDate: activity.logDate,
    content: "记录",
    learnedContent: "成果",
    blockers: "",
    nextStep: "",
    mastery: null,
  };
  await s.save(input, activity);
  await s.save(input, activity);
  await expect(
    s.save({ ...input, id: newId(), projectId: null }),
  ).rejects.toThrow("不匹配");
  expect(await ls.list()).toHaveLength(1);
  expect((await s.list(p)).logs).toEqual((await s.list()).logs);
  const edit = await s.save({ ...input, version: "1", mastery: 3 });
  await expect(s.remove(edit.id, "1")).rejects.toThrow("已更改");
  await s.remove(edit.id, edit.version);
  expect((await ls.list())[0].durationSeconds).toBe(900);
  await complete(task);
  await s.review(p, task, project.createdAt, {
    id: newId(),
    result: "ok",
    mastery: null,
    openQuestions: "",
    nextStep: "",
  });
  await run({ id: task, type: "reopen", to: "TODO" });
  expect((await s.list(p)).reviews[0].mastery).toBeNull();
});

it("can split timer activity without altering a settled session", async () => {
  const { TimerService, instant } = await import("@learnflow/core");
  const { db, add } = await taskSetup(new MemoryProjectStorage());
  const a = await add(),
    b = await add();
  let time = Date.parse(project.createdAt);
  const env = { newId, now: () => instant(time) };
  const service = new TimerService(db, space, env),
    ls = new LearningService(db, space, env);
  const started = await service.start({
    id: newId(),
    projectId: project.id,
    nodeId: a,
    timerMode: "STOPWATCH",
    plannedSeconds: null,
    phase: "FOCUS",
  });
  time += 3600000;
  const end = await service.act(started.id, "finish", started.version);
  const [activity] = await ls.list();
  const parts = [a, b].map((taskId) => ({
    id: newId(),
    taskId,
    allocatedDurationSeconds: 1800,
  }));
  await expect(
    ls.split(activity.id, "1", [
      { ...parts[0], allocatedDurationSeconds: 3601 },
    ]),
  ).rejects.toThrow();
  expect((await ls.list())[0].allocations).toHaveLength(1);
  await ls.split(activity.id, "1", parts);
  await ls.split(activity.id, "1", parts);
  expect((await ls.list())[0].allocations).toHaveLength(2);
  expect(await service.current()).toEqual(end);
  await ls.feedback(started.id, "学习笔记");
  const snapshot = await ls.list();
  await ls.feedback(started.id, "学习笔记");
  await expect(ls.feedback(started.id, "另一页的反馈")).rejects.toThrow(
    "已保存",
  );
  expect(await ls.list()).toEqual(snapshot);
});
