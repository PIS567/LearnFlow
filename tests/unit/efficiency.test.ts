import { expect, it } from "vitest";
import {
  AnalysisService,
  BudgetService,
  LearningService,
  PlannerService,
  RecurringService,
  ReflectionService,
  RouteImportService,
  businessDay,
  dateInZone,
  encodeCsv,
  instant,
  seedCategories,
} from "@learnflow/core";
import {
  entityIdSchema,
  parseRoutePlan,
  routeJsonSchema,
  sampleRoute,
  type RecurrenceInput,
} from "@learnflow/schemas";
import { MemoryProjectStorage, type ProjectStorage } from "@learnflow/storage";
import { project, space } from "../contracts/project-storage";
import { taskSetup } from "../contracts/task-storage";
const newId = () => entityIdSchema.parse(crypto.randomUUID());
const date = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 12).getTime();
const now = () => instant(date(2026, 12, 18));
const env = { newId, now };
const text = {
  gains: "中文收获",
  issues: "",
  improvement: "",
  next: "再练一次",
  thoughts: "",
};

it("keeps flexible make-up and excess executions tied to their original rule and zone", async () => {
  const { db, add } = await taskSetup(new MemoryProjectStorage());
  const task = await add(null, { executionMode: "RECURRING" });
  let time = Date.parse("2026-12-18T01:30:00Z");
  const svc = new RecurringService(db, space, {
    newId,
    now: () => instant(time),
  });
  const rule: RecurrenceInput = {
    mode: "FLEXIBLE",
    count: 3,
    frequency: "WEEKLY",
    interval: 1,
    weekdays: [1, 3, 5],
    effectiveOn: "2026-12-14",
    endsOn: null,
    paused: false,
    timeZone: "America/Los_Angeles",
  };
  const first = newId();
  await svc.setRule(first, task, null, rule);
  await expect(svc.record(newId(), task, "2026-12-18")).rejects.toThrow(
    "执行日期",
  );
  expect(dateInZone(instant(time), "Asia/Shanghai")).toBe("2026-12-18");
  expect(dateInZone(instant(time), rule.timeZone)).toBe("2026-12-17");
  const execution = newId();
  await svc.record(execution, task, "2026-12-14");
  await svc.record(execution, task, "2026-12-14");
  for (let i = 0; i < 4; i++) await svc.record(newId(), task, "2026-12-17");
  await svc.setRule(
    newId(),
    task,
    { id: first, version: "1" },
    {
      ...rule,
      effectiveOn: "2026-12-21",
      count: 1,
      timeZone: "Asia/Shanghai",
    },
  );
  const earlier = (await svc.read("2026-12-17")).items[0];
  expect(earlier.period).toMatchObject({
    actual: 5,
    target: 3,
    extra: 2,
    percent: 100,
    start: "2026-12-14",
  });
  expect(earlier.history.every((e) => e.ruleId === first)).toBe(true);
  const pending = earlier.newest!;
  await svc.setRule(pending.id, task, pending, {
    ...rule,
    effectiveOn: "2026-12-21",
    count: 2,
    timeZone: "Asia/Shanghai",
  });
  time = Date.parse("2026-12-22T01:30:00Z");
  expect((await svc.read("2026-12-22")).items[0].period).toMatchObject({
    actual: 0,
    target: 2,
  });
  await svc.withdraw(execution, "1");
  expect((await svc.read("2026-12-17")).items[0].period?.actual).toBe(4);
});

it("clamps fixed monthly schedules to month end and retains the missed weekly slot for make-up", async () => {
  const { db, add } = await taskSetup(new MemoryProjectStorage());
  const svc = new RecurringService(db, space, {
    newId,
    now: () => instant(Date.parse("2026-03-01T12:00:00Z")),
  });
  const task = await add(null, { executionMode: "RECURRING" });
  const base: RecurrenceInput = {
    mode: "FIXED",
    count: 1,
    frequency: "MONTHLY",
    interval: 1,
    weekdays: [],
    effectiveOn: "2026-01-31",
    endsOn: null,
    paused: false,
    timeZone: "UTC",
  };
  await svc.setRule(newId(), task, null, base);
  expect((await svc.read("2026-02-28")).items[0].period).toMatchObject({
    scheduled: true,
    target: 1,
  });
  await expect(svc.record(newId(), task, "2026-02-27")).rejects.toThrow("没有");
  await svc.record(newId(), task, "2026-02-28");
  const weekly = await add(null, { executionMode: "RECURRING" });
  await svc.setRule(newId(), weekly, null, {
    ...base,
    frequency: "WEEKLY",
    weekdays: [1, 3],
    effectiveOn: "2026-02-01",
  });
  expect(
    (await svc.read("2026-02-27")).items.find((r) => r.task.id === weekly)
      ?.period,
  ).toMatchObject({ scheduled: false, overdue: "2026-02-23", target: 2 });
});

it("separates confirmed plans from recommendations, actual time, overrides, and settlement history", async () => {
  const { db, add, service, read } = await taskSetup(
    new MemoryProjectStorage(),
  );
  const task = await add(null, { title: "可学习", estimatedMinutes: 20 });
  const blocked = await add(null, { title: "等待前置", estimatedMinutes: 20 });
  await service.apply((await read()).snapshot, {
    type: "batch",
    id: newId(),
    link: [{ id: newId(), nodeId: blocked, prerequisiteNodeId: task }],
  });
  const day = businessDay(now()),
    budget = new BudgetService(db, space, env);
  const plans = new PlannerService(db, space, env),
    analysis = new AnalysisService(db, space, env);
  await budget.saveWeek([30, 30, 30, 30, 30, 30, 30], null);
  expect((await plans.read(day)).suggestions.map((c) => c.task.id)).toEqual([
    task,
  ]);
  expect((await plans.read(day)).items).toEqual([]);
  const id = newId(),
    fields = { minutes: 20, priority: 2, required: true };
  await plans.confirm(day, [{ id, taskId: task, fields }], "RECOMMENDED");
  await plans.confirm(day, [{ id, taskId: task, fields }], "RECOMMENDED");
  await budget.override(day, 0, null);
  const learning = new LearningService(db, space, env);
  await learning.save({
    id: newId(),
    logDate: day,
    projectId: project.id,
    durationSeconds: 1800,
    content: "已练习",
    memo: "",
    allocations: [
      { id: newId(), taskId: task, allocatedDurationSeconds: 1800 },
    ],
    startedAt: null,
    endedAt: null,
  });
  expect(await plans.read(day)).toMatchObject({
    planned: 20,
    budget: 0,
    actual: 1800,
    suggestions: [],
    items: [{ id, actualSeconds: 1800, required: true }],
  });
  const next = "2026-12-19";
  await plans.settle(id, "1", "MOVED", next);
  await plans.settle(id, "1", "MOVED", next);
  expect((await plans.read(next)).items).toMatchObject([
    { movedFromId: id, status: "PLANNED", actualSeconds: 0 },
  ]);
  expect(await analysis.read(day, "day")).toMatchObject({
    total: 1800,
    planned: 20,
    delayed: 1,
    active: 1,
  });
  expect((await budget.read(next)).minutes).toBe(30);
});

it("keeps a review snapshot immutable when writing source data and editing subjective text later", async () => {
  const { db } = await taskSetup(new MemoryProjectStorage());
  const service = new ReflectionService(db, space, env),
    day = businessDay(now()),
    id = newId();
  const scope = {
    kind: "day" as const,
    start: day,
    end: day,
    projectId: null,
    goalId: null,
  };
  const review = await service.create(id, scope, text);
  await new LearningService(db, space, env).save({
    id: newId(),
    logDate: day,
    projectId: project.id,
    durationSeconds: 1800,
    content: "下一次",
    memo: "",
    allocations: [],
    startedAt: null,
    endedAt: null,
  });
  await service.edit(id, "1", { ...text, gains: "修订" });
  expect((await service.read()).entries[0]).toMatchObject({
    snapshot: review.snapshot,
    text: { gains: "修订" },
  });
  expect(
    (await new AnalysisService(db, space, env).read(day, "day")).total,
  ).toBe(1800);
});

it("validates portable routes, rolls back import receipts with the project, and replays confirmation", async () => {
  const store = new MemoryProjectStorage();
  const identity = {
    userId: project.createdBy,
    deviceId: newId(),
    workspaceId: space,
  };
  const categories = await store.transaction(space, async (tx) => {
    await seedCategories(tx, space, env);
    return tx.categories.list();
  });
  const raw = JSON.stringify(sampleRoute);
  expect(parseRoutePlan(raw).tasks).toHaveLength(3);
  expect(routeJsonSchema()).toHaveProperty(
    "properties.format.const",
    "learning-plan-v1",
  );
  expect(() =>
    parseRoutePlan(JSON.stringify({ ...sampleRoute, format: "other" })),
  ).toThrow("format");
  expect(() =>
    parseRoutePlan(
      JSON.stringify({
        ...sampleRoute,
        tasks: [...sampleRoute.tasks, sampleRoute.tasks[0]],
      }),
    ),
  ).toThrow("重复");
  expect(() =>
    parseRoutePlan(
      JSON.stringify({
        ...sampleRoute,
        dependencies: [{ task: "listen", requires: "week1" }],
      }),
    ),
  ).toThrow("执行环");
  expect(() =>
    parseRoutePlan(
      JSON.stringify({
        ...sampleRoute,
        metrics: [...sampleRoute.metrics, ...sampleRoute.metrics],
      }),
    ),
  ).toThrow("metrics");
  let fail = true;
  const db: ProjectStorage = {
    transaction: (s, work) =>
      store.transaction(s, (tx) =>
        work({
          ...tx,
          async save(key, row) {
            if (
              fail &&
              key === "batches" &&
              "request" in row &&
              row.request.startsWith("learning-plan-v1")
            )
              throw Error("injected receipt failure");
            return tx.save(key, row);
          },
        }),
      ),
  };
  const service = new RouteImportService(db, identity, env);
  const token = newId(),
    category = categories[0].id;
  await expect(service.confirm(token, category, raw, raw)).rejects.toThrow(
    "injected",
  );
  expect(await store.transaction(space, (tx) => tx.projects.list())).toEqual(
    [],
  );
  expect(await store.transaction(space, (tx) => tx.all("metrics"))).toEqual([]);
  fail = false;
  const result = await service.confirm(token, category, raw, raw);
  expect((await service.confirm(token, category, raw, raw)).id).toBe(result.id);
  expect((await service.preview("  " + raw)).duplicateId).toBe(result.id);
  await expect(service.confirm(newId(), category, raw, raw)).rejects.toThrow(
    "此前已导入",
  );
});

it("exports Excel-readable Chinese and quotes untrusted formula-shaped cells", () => {
  const result = encodeCsv(
    ["标题", "用时"],
    [
      ['笔记,"例"\n第二行', 60],
      ["  =SUM(1,2)", null],
    ],
  );
  expect(result).toBe(
    '\uFEFF"标题","用时"\r\n"笔记,""例""\n第二行","60"\r\n"\'  =SUM(1,2)",""\r\n',
  );
});
