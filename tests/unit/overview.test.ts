import { it, expect } from "vitest";
import {
  dailySeconds,
  instant,
  OverviewService,
  TimerService,
  LearningService,
  businessDay,
} from "@learnflow/core";
import { entityIdSchema } from "@learnflow/schemas";
import { MemoryProjectStorage } from "@learnflow/storage";
import { taskSetup } from "../contracts/task-storage";
import { project, space } from "../contracts/project-storage";
it("splits active intervals at local midnight and carries partial seconds", () => {
  const t = new Date(2026, 11, 16).getTime();
  expect([
    ...dailySeconds([
      { start: instant(t - 10500), end: instant(t + 20500) },
      { start: instant(t + 30000), end: instant(t + 40000) },
    ]).values(),
  ]).toEqual([10, 31]);
});
it("aggregates time once across assignments, excludes breaks and reverses a completion", async () => {
  const { db, add, complete, run } = await taskSetup(
    new MemoryProjectStorage(),
  );
  let ms = Date.parse(project.createdAt);
  const env = {
    newId: () => entityIdSchema.parse(crypto.randomUUID()),
    now: () => instant(ms),
  };
  const s = new OverviewService(db, space, env),
    timer = new TimerService(db, space, env);
  const a = await add(null, { dueAt: env.now() }),
    b = await add();
  await complete(a);
  await new LearningService(db, space, env).save({
    id: env.newId(),
    projectId: project.id,
    logDate: businessDay(env.now()),
    durationSeconds: 1200,
    content: "x",
    memo: "",
    startedAt: null,
    endedAt: null,
    allocations: [a, b].map((taskId) => ({
      id: env.newId(),
      taskId,
      allocatedDurationSeconds: 600,
    })),
  });
  const base = new Date(ms);
  base.setHours(12, 0, 0, 0);
  ms = base.getTime();
  for (const phase of ["FOCUS", "BREAK"] as const) {
    const started = await timer.start({
      id: env.newId(),
      projectId: null,
      nodeId: null,
      timerMode: "POMODORO",
      phase,
      plannedSeconds: phase === "BREAK" ? 300 : 1500,
    });
    ms += 1800000;
    await timer.act(started.id, "recover", "1");
  }
  expect(await s.read()).toMatchObject({
    seconds: 2700,
    focus: 1500,
    completed: 1,
    streak: 1,
    tomatoes: 1,
    total: 2700,
  });
  await run({ id: a, type: "reopen", to: "TODO" });
  expect((await s.read()).completed).toBe(0);
});
