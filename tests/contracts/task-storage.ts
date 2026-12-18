import { TaskService } from "@learnflow/core";
import {
  entityIdSchema,
  type TaskCommand,
  type TaskInput,
} from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import type { ProjectStorage } from "@learnflow/storage";
import { project, space } from "./project-storage";
const newId = () => entityIdSchema.parse(crypto.randomUUID());
export async function taskSetup(db: ProjectStorage) {
  const service = new TaskService(db, space, {
    newId,
    now: () => project.createdAt,
  });
  await db.transaction(space, (tx) => tx.projects.put(project, null));
  const read = () => service.read(project.id);
  const run = async (cmd: TaskCommand) =>
    service.apply((await read()).snapshot, cmd);
  async function add(
    parentId: EntityId | null = null,
    fields: Partial<TaskInput> = {},
  ) {
    const id = newId();
    await run({
      type: "create",
      id,
      parentId,
      fields: { title: "练习", ...fields },
    });
    return id;
  }
  return {
    db,
    read,
    run,
    service,
    add,
    complete: (id: EntityId) => run({ type: "complete", id, confirmed: true }),
    confirm: (id: EntityId) =>
      run({ type: "confirmParent", id, confirmed: true }),
    move: (
      id: EntityId,
      parentId: EntityId | null,
      before: EntityId | null = null,
    ) => run({ type: "move", id, parentId, before }),
  };
}
function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why);
}
async function reject(work: Promise<unknown>, why: string) {
  try {
    await work;
  } catch (e) {
    check(
      e instanceof Error && e.message.includes(why),
      "unexpected " + String(e),
    );
    return;
  }
  throw new Error("expected rejection " + why);
}
export const taskStorageCases = {
  batchContract,
  async fiveLevelsAndHiddenDepth(db: ProjectStorage) {
    const { add, move, read, run } = await taskSetup(db);
    const a = await add(null, { nodeType: "STAGE" }),
      b = await add(a),
      c = await add(b),
      d = await add(c),
      e = await add(d);
    check((await read()).rows[4].depth === 5, "fifth level");
    await reject(add(e), "五层");
    await reject(move(a, e), "环");
    const foreign = { ...project, id: newId() };
    await db.transaction(space, (tx) => tx.projects.put(foreign, null));
    const service = new TaskService(db, space, {
      newId,
      now: () => project.createdAt,
    });
    const other = newId();
    await service.apply((await service.read(foreign.id)).snapshot, {
      type: "create",
      id: other,
      parentId: null,
      fields: { title: "其他" },
    });
    await reject(move(a, other), "不在当前项目");
    const branch = await add(),
      tip = await add(branch);
    await run({ type: "archive", id: tip });
    await reject(move(branch, d), "五层");
    await move(branch, c, d);
    const result = await run({ type: "restore", id: tip });
    check(
      result.rows.map((t) => t.id).join() ===
        [a, b, c, branch, tip, d, e].join(),
      "branch placement",
    );
    await reject(move(a, null, tip), "插入位置");
    check((await read()).rows[4].depth === 5, "depth after restore");
  },
  async parentConfirmationAndHistory(db: ProjectStorage) {
    const { add, read, run, complete, confirm } = await taskSetup(db);
    const top = await add(),
      parent = await add(top, { nodeType: "MILESTONE" }),
      leaf = await add(parent);
    await reject(complete(parent), "子任务");
    await reject(confirm(top), "确认条件");
    await run({ type: "start", id: leaf });
    const first = await complete(leaf);
    check(
      first.rows[0].status === "TODO" &&
        first.rows[1].status === "AWAITING_CONFIRMATION" &&
        !first.rows[1].completedAt,
      "no automatic completion",
    );
    await reject(complete(parent), "子任务");
    check(
      (await confirm(parent)).rows[0].status === "AWAITING_CONFIRMATION",
      "next level",
    );
    await confirm(top);
    await reject(run({ type: "reopen", id: parent, to: "TODO" }), "具体子任务");
    const again = await complete(leaf);
    check(
      again.rows.every((t) => t.status === "DONE" && t.history.length === 1),
      "no duplicate",
    );
    const opened = await run({ type: "reopen", id: leaf, to: "previous" });
    check(
      opened.rows.every(
        (t) =>
          t.status === "IN_PROGRESS" &&
          !t.completedAt &&
          t.history[0].reopenedAt,
      ),
      "reopened history",
    );
    await complete(leaf);
    await run({ type: "reopen", id: leaf, to: "TODO" });
    const final = (await read()).rows[2];
    check(
      final.status === "TODO" && final.history.length === 2,
      "second round",
    );
  },
  async reorderAndConflict(db: ProjectStorage) {
    const { add, service, read, move, run } = await taskSetup(db);
    const a = await add(),
      b = await add(),
      c = await add();
    const { snapshot } = await read();
    await move(c, null, a);
    await reject(
      service.apply(snapshot, {
        type: "move",
        id: b,
        parentId: null,
        before: c,
      }),
      "conflict",
    );
    const ordered = await read();
    check(
      ordered.rows.map((t) => t.id).join() === [c, a, b].join(),
      "stable sort",
    );
    check(
      ordered.rows.every((r, i) => r.version === 2n && r.sortOrder === i),
      "one revision",
    );
    await run({ type: "edit", id: b, fields: { title: "修改" } });
    await reject(
      service.apply(ordered.snapshot, { type: "archive", id: a }),
      "conflict",
    );
    const next = await read();
    await db.transaction(space, (tx) =>
      tx.projects.put({ ...project, version: 2n }, 1n),
    );
    await reject(
      service.apply(next.snapshot, { type: "archive", id: a }),
      "conflict",
    );
    const latest = await read();
    await add();
    await reject(
      service.apply(latest.snapshot, { type: "delete", id: a }),
      "conflict",
    );
  },
};

export async function batchContract(db: ProjectStorage) {
  const { read, service, run, complete, add } = await taskSetup(db);
  const parent = newId(),
    a = newId(),
    b = newId(),
    c = newId();
  const start = (await read()).snapshot;
  const link = (nodeId: EntityId, prerequisiteNodeId: EntityId) => ({
    id: newId(),
    nodeId,
    prerequisiteNodeId,
  });
  const cmd = {
    type: "batch" as const,
    id: newId(),
    create: [a, b, c, parent].map((id, i) => ({
      id,
      parentId: id === parent ? null : parent,
      fields: { title: "ABCP"[i] },
    })),
    link: [link(b, a), link(c, b)],
  };
  const preview = await service.preview(start, cmd);
  check(
    preview.proposed.rows.length === 4 && !(await read()).rows.length,
    "dry run",
  );
  await preview.confirm();
  await preview.confirm();
  await reject(service.apply(start, { ...cmd, link: [] }), "conflict");
  const snap = (await read()).snapshot;
  for (const [edge, why] of [
    [link(a, c), "环"],
    [link(a, a), "环"],
    [link(b, a), "重复"],
    [link(a, newId()), "跨项目"],
  ] as const)
    await reject(
      service.preview(snap, { type: "batch", id: newId(), link: [edge] }),
      why,
    );
  await reject(complete(b), "请先完成");
  await complete(a);
  await complete(b);
  await run({ type: "reopen", id: a, to: "TODO" });
  check((await read()).rows[2].blocked[0] === "A", "reopened");
  const other = await add();
  await reject(
    service.apply(snap, {
      type: "batch",
      id: newId(),
      moves: [{ id: other, parentId: a }],
    }),
    "conflict",
  );
  const move = await service.preview((await read()).snapshot, {
    type: "batch",
    id: newId(),
    moves: [{ id: other, parentId: parent, before: b }],
    unlink: [cmd.link[0].id],
  });
  const after = await move.confirm();
  check(
    after.rows[2].id === other && !after.rows[3].blocked.length,
    "move and unlink",
  );
}
