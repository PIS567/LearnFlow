import { expect, it } from "vitest";
import { MetricService } from "@learnflow/core";
import {
  entityIdSchema,
  metricInput,
  type MetricInput,
} from "@learnflow/schemas";
import { MemoryProjectStorage } from "@learnflow/storage";
import { project, space } from "../contracts/project-storage";
import { taskSetup } from "../contracts/task-storage";
const newId = () => entityIdSchema.parse(crypto.randomUUID());
const fields: MetricInput = {
  name: "阅读",
  unit: "页",
  aggregation: "SUM",
  metricRole: "COMPLETION",
  inputMode: "MANUAL",
  metricType: "COUNT",
  targetValue: "40",
  isPrimary: true,
};
it("validates configuration matrix independently from historical payloads", () => {
  for (const patch of [
    { unit: " " },
    { targetValue: "0" },
    { targetValue: "1.11111" },
    { inputMode: "TIMER" },
    { aggregation: "AVERAGE" },
    { inputMode: "TASKS", metricType: "TASK", metricRole: "MASTERY" },
  ])
    expect(metricInput.safeParse({ ...fields, ...patch }).success).toBe(false);
  for (const patch of [
    {
      inputMode: "TIMER",
      metricType: "DURATION",
      metricRole: "INVESTMENT",
      unit: "分钟",
    },
    { metricType: "TASK", inputMode: "TASKS" },
    { metricType: "RATING", aggregation: "AVERAGE" },
    { metricType: "SCORE", aggregation: "MAX" },
  ])
    expect(metricInput.safeParse({ ...fields, ...patch }).success).toBe(true);
});
it("atomically changes primary, rejects stale changes and rolls back on duplicate IDs", async () => {
  const { db } = await taskSetup(new MemoryProjectStorage());
  const s = new MetricService(db, space, {
      newId,
      now: () => project.createdAt,
    }),
    p = project.id,
    a = newId(),
    b = newId();
  const save = (stamp: string, id: typeof a, isPrimary = true) =>
    s.apply(p, stamp, { type: "save", id, fields: { ...fields, isPrimary } });
  const first = await save((await s.read(p)).stamp, a);
  expect(await save(first.stamp, a)).toEqual(first);
  const second = await save(first.stamp, b, false);
  const third = await s.apply(p, second.stamp, { type: "primary", id: b });
  expect(third.items.filter((m) => m.isPrimary).map((m) => m.id)).toEqual([b]);
  await expect(
    s.apply(p, second.stamp, { type: "primary", id: a }),
  ).rejects.toThrow("conflict");
  const fourth = await s.apply(p, third.stamp, { type: "remove", id: b });
  expect(fourth.primary).toBeUndefined();
  const selected = await s.apply(p, fourth.stamp, { type: "primary", id: a });
  await expect(save(selected.stamp, b)).rejects.toThrow("conflict");
  expect(await s.read(p)).toEqual(selected);
});

it("initializes from the frozen template once", async () => {
  const db = new MemoryProjectStorage();
  await db.transaction(space, (tx) =>
    tx.projects.put(
      {
        ...project,
        settings: {
          template: {
            version: 1,
            tasks: [],
            metric: { name: "阅读页数", unit: "页", kind: "COUNT" },
          },
        },
      },
      null,
    ),
  );
  const s = new MetricService(db, space, {
    newId,
    now: () => project.createdAt,
  });
  const one = await s.initialize(project.id, newId());
  expect(one.primary?.name).toBe("阅读页数");
  expect(await s.initialize(project.id, newId())).toEqual(one);
});
