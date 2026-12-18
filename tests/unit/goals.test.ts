import { expect, it } from "vitest";
import {
  GoalService,
  MetricService,
  ProgressService,
  type Environment,
} from "@learnflow/core";
import { entityIdSchema, type GoalInput } from "@learnflow/schemas";
import { MemoryProjectStorage } from "@learnflow/storage";
import { project, space } from "../contracts/project-storage";

const env: Environment = {
  now: () => project.createdAt,
  newId: () => entityIdSchema.parse(crypto.randomUUID()),
};
const annual: GoalInput = {
  name: "年度计划",
  description: "",
  categoryId: null,
  periodType: "YEAR",
  startDate: "2026-01-01",
  dueDate: "2026-12-31",
  parentGoalId: null,
  priority: 2,
  mode: "CHILDREN",
  targetValue: null,
  currentValue: "0",
  unit: "",
  metricId: null,
  weight: null,
};

it("uses explicitly selected metrics and declines mixed-unit project aggregation", async () => {
  const db = new MemoryProjectStorage();
  const projects = [project, { ...project, id: env.newId(), title: "课程" }];
  await db.transaction(space, async (tx) => {
    for (const p of projects) await tx.projects.put(p, null);
  });
  const metrics = new MetricService(db, space, env);
  const events = new ProgressService(db, space, env);
  const ids = [env.newId(), env.newId()];
  for (const [i, p] of projects.entries()) {
    const current = await metrics.read(p.id);
    await metrics.apply(p.id, current.stamp, {
      type: "save",
      id: ids[i],
      fields: {
        name: "进度",
        unit: i === 0 ? "页" : "章",
        metricType: "COUNT",
        aggregation: "SUM",
        inputMode: "MANUAL",
        metricRole: "COMPLETION",
        targetValue: "100",
        isPrimary: false,
      },
    });
    await events.record(
      p.id,
      {
        id: env.newId(),
        metricId: ids[i],
        occurredAt: env.now(),
        value: "25.5",
        nodeId: null,
        sourceKey: null,
        note: null,
        operation: "ADD",
      },
      "1",
    );
  }
  const service = new GoalService(db, space, env);
  const input: GoalInput = {
    ...annual,
    mode: "PROJECTS",
    targetValue: "50",
    unit: "页",
  };
  const goal = await service.save(env.newId(), null, input);
  await service.link(goal.id, "1", project.id, ids[0]);
  expect((await service.read()).goals[0].progress).toMatchObject({
    actual: "25.5",
    percent: 51,
  });
  await service.link(goal.id, "2", projects[1].id, ids[1]);
  expect((await service.read()).goals[0].progress).toMatchObject({
    percent: null,
    reason: expect.stringContaining("同单位"),
  });
  await service.save(goal.id, "3", {
    ...input,
    mode: "METRIC",
    metricId: ids[1],
    targetValue: null,
  });
  expect((await service.read()).goals[0].progress).toMatchObject({
    percent: 25.5,
    unit: "章",
  });
});
it("validates goal hierarchy, calculates explicit weights, and detaches children atomically", async () => {
  const service = new GoalService(new MemoryProjectStorage(), space, env);
  const parent = await service.save(env.newId(), null, annual);
  const input: GoalInput = {
    ...annual,
    mode: "MANUAL",
    periodType: "QUARTER",
    parentGoalId: parent.id,
    targetValue: "100",
    currentValue: "100",
    weight: 1,
  };
  const child = await service.save(env.newId(), null, input);
  const other = await service.save(env.newId(), null, {
    ...input,
    currentValue: "20",
    weight: 3,
  });
  expect(
    (await service.read()).goals.find((g) => g.id === parent.id)?.progress
      .percent,
  ).toBe(40);
  await expect(
    service.save(parent.id, parent.version, {
      ...annual,
      parentGoalId: child.id,
    }),
  ).rejects.toThrow("父目标");
  await expect(
    service.save(child.id, child.version, {
      ...input,
      startDate: "2025-12-01",
    }),
  ).rejects.toThrow("父目标");
  await service.change(parent.id, parent.version, "删除");
  const state = await service.read();
  expect(state.goals.map((g) => g.id).sort()).toEqual(
    [child.id, other.id].sort(),
  );
  expect(state.goals.every((g) => g.parentGoalId === null)).toBe(true);
  expect(state.history.filter((h) => h.action === "父目标删除")).toHaveLength(
    2,
  );
});
it("links one project to two goals independently and protects stale revisions", async () => {
  const db = new MemoryProjectStorage();
  await db.transaction(space, (tx) =>
    tx.projects.put({ ...project, version: 1n }, null),
  );
  const service = new GoalService(db, space, env);
  const first = await service.save(env.newId(), null, annual);
  const second = await service.save(env.newId(), null, annual);
  await service.link(first.id, first.version, project.id, null);
  await service.link(second.id, second.version, project.id, null);
  await expect(
    service.link(first.id, first.version, project.id, null, true),
  ).rejects.toThrow("conflict");
  await service.link(first.id, "2", project.id, null, true);
  const state = await service.read();
  expect(state.links.map((l) => l.goalId)).toEqual([second.id]);
  expect(state.projects.map((p) => p.id)).toEqual([project.id]);
});
