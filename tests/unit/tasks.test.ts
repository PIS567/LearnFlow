import { it, expect } from "vitest";
import { MemoryProjectStorage } from "@learnflow/storage";
import { taskSetup } from "../contracts/task-storage";
import { space, project } from "../contracts/project-storage";
const setup = () => taskSetup(new MemoryProjectStorage());
it("keeps recurring tasks at leaves on creation, editing and moving even with tombstones", async () => {
  const { add, run, move, complete } = await setup();
  const repeat = await add(null, { executionMode: "RECURRING" }),
    one = await add(),
    child = await add(one);
  await expect(add(repeat)).rejects.toThrow("叶子");
  await expect(move(one, repeat)).rejects.toThrow("叶子");
  await run({ type: "delete", id: child });
  await expect(
    run({ type: "edit", id: one, fields: { executionMode: "RECURRING" } }),
  ).rejects.toThrow("叶子");
  await expect(complete(repeat)).rejects.toThrow("周期执行");
});
it("requires a positive threshold, explicit confirmation or every checklist item", async () => {
  const { add, read, run } = await setup();
  await expect(
    add(null, { leafMode: "METRIC", completionCriteria: { target: 0 } }),
  ).rejects.toThrow();
  const a = await add(null, {
    leafMode: "METRIC",
    completionCriteria: { target: 12 },
  });
  const b = await add(null, {
    leafMode: "CHECKLIST",
    completionCriteria: { items: ["案例", "复述"] },
  });
  const cmd = { type: "complete", confirmed: true } as const;
  await expect(run({ ...cmd, id: a, value: 11 })).rejects.toThrow("目标");
  await expect(run({ ...cmd, id: b, checked: [true, false] })).rejects.toThrow(
    "清单",
  );
  await expect(run({ ...cmd, id: b, checked: [true] })).rejects.toThrow("清单");
  await expect(
    run({
      type: "edit",
      id: a,
      fields: { ...{ status: "DONE" }, title: "越级" },
    }),
  ).rejects.toThrow();
  expect((await read()).rows.map((t) => t.status)).toEqual(["TODO", "TODO"]);
  await run({ ...cmd, id: a, value: 12 });
  const done = await run({ ...cmd, id: b, checked: [true, true] });
  expect(done.rows.map((t) => t.history[0].mode)).toEqual([
    "METRIC",
    "CHECKLIST",
  ]);
});
it("restores only the selected hidden root and invalidates confirmation when eligibility changes", async () => {
  const { add, run, confirm, complete, move } = await setup();
  const p = await add(),
    a = await add(p),
    b = await add(p),
    c = await add(b);
  await complete(a);
  await run({ type: "archive", id: c });
  const hidden = await run({ type: "delete", id: b });
  expect(hidden.rows[0].status).toBe("AWAITING_CONFIRMATION");
  await expect(move(c, null)).rejects.toThrow("不可见");
  await expect(add(b)).rejects.toThrow("不可见");
  await confirm(p);
  const restored = await run({ type: "restore", id: b });
  expect(restored.rows[0]).toMatchObject({
    status: "IN_PROGRESS",
    completedAt: null,
    history: [{ reopenedAt: project.createdAt }],
  });
  expect(restored.hidden.map((t) => t.id)).toEqual([c]);
  await move(b, null);
  const none = await run({ type: "archive", id: a });
  expect(none.rows[0]).toMatchObject({
    status: "IN_PROGRESS",
    completionMode: "MANUAL",
  });
  const back = await run({ type: "restore", id: a });
  expect(back.rows[0].status).toBe("AWAITING_CONFIRMATION");
  expect(back.rows[1].history).toHaveLength(1);
  await confirm(p);
  await add(p);
  const result = await run({ type: "restore", id: c });
  expect(result.rows[0].status).toBe("IN_PROGRESS");
  expect(result.rows.at(-1)?.parentId).toBe(b);
});
it("rejects archived or deleted project writes", async () => {
  const { add, db, read } = await setup();
  await db.transaction(space, (tx) =>
    tx.projects.put({ ...project, status: "ARCHIVED", version: 2n }, 1n),
  );
  expect((await read()).readOnly).toBe(true);
  await expect(add()).rejects.toThrow("恢复项目");
  await db.transaction(space, (tx) =>
    tx.projects.put(
      { ...project, deletedAt: project.updatedAt, version: 3n },
      2n,
    ),
  );
  await expect(read()).rejects.toThrow("已删除");
});

it("requires fresh parent confirmation after moving a completed child under a completed leaf", async () => {
  const { add, move, confirm, complete, run } = await setup();
  const p = await add(),
    a = await add();
  await complete(p);
  await complete(a);
  const updated = await move(a, p);
  expect(updated.rows[0]).toMatchObject({
    status: "AWAITING_CONFIRMATION",
    completedAt: null,
    history: [{ reopenedAt: project.createdAt }],
  });
  await confirm(p);
  await run({ type: "archive", id: a });
  const restored = await run({ type: "restore", id: a });
  expect(restored.rows[0].status).toBe("AWAITING_CONFIRMATION");
});

it("uses only TODO when an old completed leaf has no previous state", async () => {
  const { add, db, run, read } = await setup();
  const id = await add();
  await db.transaction(space, async (tx) => {
    const [leaf] = await tx.tasks.includingHidden(project.id);
    await tx.tasks.put(
      {
        ...leaf,
        status: "DONE",
        completedAt: project.createdAt,
        legacyCompletedAt: project.createdAt,
        version: 2n,
      },
      1n,
    );
  });
  await expect(run({ type: "reopen", id, to: "previous" })).rejects.toThrow(
    "待办",
  );
  expect((await read()).rows[0].status).toBe("DONE");
  const result = await run({ type: "reopen", id, to: "TODO" });
  expect(result.rows[0]).toMatchObject({
    status: "TODO",
    history: [
      {
        previous: null,
        mode: null,
        completedAt: project.createdAt,
        reopenedAt: project.createdAt,
      },
    ],
  });
});

it("rolls back a whole tree and edges when the batch receipt fails", async () => {
  const { db, service, read } = await setup();
  const { entityIdSchema } = await import("@learnflow/schemas");
  const id = () => entityIdSchema.parse(crypto.randomUUID());
  const a = id(),
    b = id();
  const plan = await service.preview((await read()).snapshot, {
    type: "batch",
    id: id(),
    create: [a, b].map((id) => ({
      id,
      parentId: null,
      fields: { title: "x" },
    })),
    link: [{ id: id(), nodeId: b, prerequisiteNodeId: a }],
  });
  const tx = db.transaction.bind(db);
  const { vi } = await import("vitest");
  const spy = vi.spyOn(db, "transaction").mockImplementationOnce((s, work) =>
    tx(s, (repo) =>
      work({
        ...repo,
        async save(key, value) {
          if (key === "batches") throw Error("quota");
          await repo.save(key, value);
        },
      }),
    ),
  );
  await expect(plan.confirm()).rejects.toThrow("quota");
  spy.mockRestore();
  expect((await read()).rows).toEqual([]);
  expect((await plan.confirm()).rows[1].blocked).toEqual(["x"]);
});

it("checks the final shape of a mixed batch with a temporarily cyclic swap", async () => {
  const { service, read, add } = await setup();
  const { entityIdSchema } = await import("@learnflow/schemas");
  const a = await add(),
    b = await add(a);
  const cmd = {
    type: "batch" as const,
    id: entityIdSchema.parse(crypto.randomUUID()),
    moves: [
      { id: a, parentId: b },
      { id: b, parentId: null },
    ],
  };
  const plan = await service.preview((await read()).snapshot, cmd);
  expect((await plan.confirm()).rows.map((t) => t.id)).toEqual([b, a]);
});
