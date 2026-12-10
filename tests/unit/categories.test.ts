import { beforeEach, expect, it } from "vitest";
import {
  CategoryService,
  seedCategories,
  snapshotTemplate,
} from "@learnflow/core";
import {
  entityIdSchema,
  workspaceIdSchema,
  utcInstantSchema,
} from "@learnflow/schemas";
import { MemoryProjectStorage } from "@learnflow/storage";
import type { CategoryInput } from "@learnflow/shared-types";
import { project, space } from "../contracts/project-storage";

const env = {
  newId: () => entityIdSchema.parse(crypto.randomUUID()),
  now: () => utcInstantSchema.parse("2026-12-10T12:00:00.000Z"),
};
const input: CategoryInput = {
  name: "练琴",
  icon: "music",
  color: "#276859",
  template: {
    version: 1,
    tasks: ["练习音阶"],
    metric: { kind: "DURATION", name: "练习时长", unit: "分钟" },
  },
};
let db: MemoryProjectStorage;
let service: CategoryService;
beforeEach(async () => {
  db = new MemoryProjectStorage();
  service = new CategoryService(db, space, env);
  await db.transaction(space, (tx) => seedCategories(tx, space, env));
});
it("seeds nine stable presets, once per workspace, and protects system categories", async () => {
  const first = await service.list();
  expect(first.map((c) => c.name)).toEqual([
    "阅读",
    "语言",
    "考试",
    "课程",
    "编程",
    "技能",
    "学术",
    "兴趣",
    "其他",
  ]);
  await db.transaction(space, (tx) => seedCategories(tx, space, env));
  expect(await service.list()).toEqual(first);
  await expect(
    service.update(first[0].id, first[0].version, input),
  ).rejects.toThrow("read-only");
});
it("rejects ID, name and stale-version conflicts, while another workspace can reuse the name", async () => {
  const created = await service.create(env.newId(), input);
  await expect(
    service.create(created.id, { ...input, name: "古琴" }),
  ).rejects.toThrow("conflict");
  await expect(
    service.create(env.newId(), { ...input, name: " 练琴 " }),
  ).rejects.toThrow("duplicate-name");
  const other = new CategoryService(
    db,
    workspaceIdSchema.parse(crypto.randomUUID()),
    env,
  );
  expect(await other.list()).toEqual([]);
  await expect(other.update(created.id, 1n, input)).rejects.toThrow("missing");
  await other.create(env.newId(), input);
  await service.update(created.id, 1n, { ...input, name: "古琴" });
  await expect(service.update(created.id, 1n, input)).rejects.toThrow(
    "conflict",
  );
});
it("preserves the metric and task snapshot already assigned to a project", async () => {
  const created = await service.create(env.newId(), input);
  const snapshot = snapshotTemplate(created);
  await db.transaction(space, (tx) =>
    tx.projects.put(
      {
        ...project,
        categoryId: created.id,
        settings: { template: snapshot },
      },
      null,
    ),
  );
  const updated = await service.update(created.id, 1n, {
    ...input,
    template: {
      ...input.template,
      tasks: ["练习视奏"],
      metric: { kind: "COUNT", name: "演奏曲目", unit: "首" },
    },
  });
  expect(snapshotTemplate(updated)).not.toEqual(snapshot);
  expect(
    (await db.transaction(space, (tx) => tx.projects.get(project.id)))?.settings
      .template,
  ).toEqual(snapshot);
});
it("rejects malformed colors and unsupported template versions before writing", async () => {
  await expect(
    service.create(env.newId(), { ...input, color: "bad" }),
  ).rejects.toThrow("invalid-template");
  await expect(
    service.create(env.newId(), {
      ...input,
      template: { ...input.template, version: 9 as 1 },
    }),
  ).rejects.toThrow("invalid-template");
  expect((await service.list()).length).toBe(9);
});
