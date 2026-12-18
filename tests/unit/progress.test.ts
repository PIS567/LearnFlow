import { it, expect } from "vitest";
import { aggregate } from "../../packages/progress-engine/src";
import { ProgressService, MetricService } from "@learnflow/core";
import { MemoryProjectStorage } from "@learnflow/storage";
import { entityIdSchema } from "@learnflow/schemas";
import { taskSetup } from "../contracts/task-storage";
import { project, space } from "../contracts/project-storage";
const newId = () => entityIdSchema.parse(crypto.randomUUID()),
  now = () => project.createdAt;
it("orders equal instants deterministically, keeps means exact and ignores replays", () => {
  const rows = ["3", "5"].map((value, i) => ({
    id: String(i),
    occurredAt: now(),
    value,
    deletedAt: null,
  }));
  for (const [aggregation, n] of [
    ["LATEST", "5"],
    ["MAX", "5"],
    ["MIN", "3"],
    ["AVERAGE", "4"],
  ] as const)
    expect(
      aggregate({ aggregation, targetValue: null }, [rows[1], ...rows]).actual,
    ).toBe(n);
  const m = { aggregation: "SUM" as const, targetValue: null };
  expect(aggregate(m, []).actual).toBeNull();
  expect(
    aggregate(
      m,
      rows.map((r, i) => ({ ...r, value: i ? "0.1" : "0.2" })),
    ).actual,
  ).toBe("0.3");
});
it("replays, corrects and withdraws once with independent task scope", async () => {
  const { db, add } = await taskSetup(new MemoryProjectStorage()),
    task = await add(),
    p = project.id;
  const config = new MetricService(db, space, { newId, now }),
    s = new ProgressService(db, space, { newId, now });
  const metricId = newId();
  const fields = {
    name: "页数",
    unit: "页",
    metricType: "COUNT",
    metricRole: "COMPLETION",
    inputMode: "MANUAL",
    aggregation: "SUM",
    targetValue: "40",
    isPrimary: true,
  } as const;
  const state = await config.apply(p, (await config.read(p)).stamp, {
    type: "save",
    id: metricId,
    fields,
  });
  const a = {
    id: newId(),
    value: "20",
    operation: "ADD" as const,
    metricId,
    occurredAt: now(),
    note: null,
    sourceKey: null,
    nodeId: task,
  };
  const b = { ...a, id: newId(), nodeId: null, value: "30" };
  await Promise.all([
    s.record(p, a, "1"),
    s.record(p, a, "1"),
    s.record(p, b, "1"),
  ]);
  expect((await s.read(p)).main).toMatchObject({
    actual: "50",
    percent: 125,
    reached: true,
  });
  expect((await s.read(p, task)).main?.actual).toBe("20");
  await expect(s.record(p, { ...a, value: "1" }, "1")).rejects.toThrow();
  await expect(s.record(p, { ...a, operation: "SET" }, "1")).rejects.toThrow();
  await expect(
    config.apply(p, state.stamp, {
      type: "save",
      id: metricId,
      fields: { ...fields, unit: "章" },
    }),
  ).rejects.toThrow("历史");
  const c = { ...b, id: newId(), replacesId: b.id, value: "15" };
  const tx = db.transaction.bind(db);
  const { vi } = await import("vitest");
  const spy = vi.spyOn(db, "transaction").mockImplementationOnce((s, work) =>
    tx(s, (repo) =>
      work({
        ...repo,
        async save(key, value) {
          if (key === "events" && value.id === c.id) throw Error("quota");
          await repo.save(key, value);
        },
      }),
    ),
  );
  await expect(s.record(p, c, "1")).rejects.toThrow("quota");
  spy.mockRestore();
  expect((await s.read(p)).main?.actual).toBe("50");
  await s.record(p, c, "1");
  await s.record(p, c, "1");
  expect((await s.read(p)).main?.actual).toBe("35");
  await s.withdraw(p, c.id);
  await s.withdraw(p, c.id);
  expect((await s.read(p)).main?.actual).toBe("20");
});

it("commits completion and derived events together without counting the stage", async () => {
  const { db, add, complete, run, confirm } = await taskSetup(
    new MemoryProjectStorage(),
  );
  const stage = await add(null, { nodeType: "STAGE" }),
    leaf = await add(stage),
    p = project.id;
  const config = new MetricService(db, space, { newId, now }),
    s = new ProgressService(db, space, { newId, now });
  await config.apply(p, (await config.read(p)).stamp, {
    type: "save",
    id: newId(),
    fields: {
      name: "任务",
      unit: "项",
      metricType: "TASK",
      inputMode: "TASKS",
      metricRole: "COMPLETION",
      aggregation: "SUM",
      isPrimary: true,
      targetValue: "3",
    },
  });
  await complete(leaf);
  await confirm(stage);
  expect((await s.read(p)).main?.actual).toBe("1");
  await run({ type: "reopen", id: leaf, to: "TODO" });
  expect((await s.read(p)).main?.actual).toBeNull();
  await complete(leaf);
  expect((await s.read(p)).events).toHaveLength(1);
});
