import { it, expect } from "vitest";
import { TimerService, instant, clock, LearningService } from "@learnflow/core";
import { MemoryProjectStorage } from "@learnflow/storage";
import { space } from "../contracts/project-storage";
import { entityIdSchema } from "@learnflow/schemas";
function setup() {
  let ms = Date.parse("2026-12-16T23:50:00.101Z");
  const env = {
    newId: () => entityIdSchema.parse(crypto.randomUUID()),
    now: () => instant(ms),
  };
  const db = new MemoryProjectStorage();
  const reopen = () => new TimerService(db, space, env);
  const service = reopen(),
    learning = new LearningService(db, space, env);
  const input = {
    id: env.newId(),
    projectId: null,
    nodeId: null,
    timerMode: "POMODORO" as const,
    phase: "FOCUS" as const,
    plannedSeconds: 1500,
  };
  return {
    db,
    service,
    learning,
    input,
    env,
    reopen,
    advance: (n: number) => (ms += n * 1000),
  };
}
it("persists pauses and settles simultaneous finishes only once", async () => {
  const { service, learning, input, advance, reopen } = setup();
  const start = await service.start(input);
  advance(600);
  const paused = await service.act(start.id, "pause", start.version);
  advance(300);
  expect(await reopen().current()).toEqual(paused);
  const active = await service.act(start.id, "resume", paused.version);
  advance(600);
  const [a, b] = await Promise.all([
    service.act(start.id, "finish", active.version),
    reopen().act(start.id, "interrupt", active.version),
  ]);
  expect(a).toEqual(b);
  expect(a).toMatchObject({
    durationSeconds: 1200,
    pausedSeconds: 300,
    status: "INTERRUPTED",
  });
  expect(await learning.list()).toHaveLength(1);
});
it("caps a suspended tab and accounts for rest separately", async () => {
  const { service, learning, input, advance, env } = setup();
  const a = await service.start(input);
  await expect(service.start({ ...input, id: env.newId() })).rejects.toThrow(
    "已有",
  );
  advance(2400);
  const end = await service.act(a.id, "recover", a.version);
  expect(end.durationSeconds).toBe(1500);
  expect(Date.parse(end.endedAt!) - Date.parse(a.startedAt)).toBe(1500000);
  const rest = await service.start({
    ...input,
    id: env.newId(),
    phase: "BREAK",
    plannedSeconds: 300,
  });
  advance(500);
  await service.act(rest.id, "recover", rest.version);
  expect(await learning.list()).toHaveLength(1);
});
it("stops for clock reversal and supports stopwatch recovery", async () => {
  const { service, input, advance, env } = setup();
  const s = await service.start({
    ...input,
    timerMode: "STOPWATCH",
    plannedSeconds: null,
  });
  advance(-1);
  expect(clock(s, env.now()).anomaly).toBe(true);
  await expect(service.act(s.id, "finish", s.version)).rejects.toThrow("异常");
  advance(86405);
  await expect(service.act(s.id, "finish", s.version)).rejects.toThrow("异常");
  expect(
    (
      await service.act(
        s.id,
        "finish",
        s.version,
        instant(Date.parse(s.startedAt) + 30000),
      )
    ).durationSeconds,
  ).toBe(30);
});

it("retains the running session after a failed activity insert and retries once", async () => {
  const { service, db, input, advance, learning } = setup();
  const started = await service.start(input);
  advance(600);
  const tx = db.transaction.bind(db);
  const { vi } = await import("vitest");
  const spy = vi.spyOn(db, "transaction").mockImplementationOnce((s, work) =>
    tx(s, (repo) =>
      work({
        ...repo,
        async save(key, value) {
          if (key === "activities") throw Error("quota");
          await repo.save(key, value);
        },
      }),
    ),
  );
  await expect(
    service.act(started.id, "finish", started.version),
  ).rejects.toThrow("quota");
  spy.mockRestore();
  expect(await service.current()).toEqual(started);
  expect(await learning.list()).toHaveLength(0);
  await service.act(started.id, "finish", started.version);
  await service.act(started.id, "finish", started.version);
  expect(await learning.list()).toHaveLength(1);
});
