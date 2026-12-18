import { z } from "zod";
import { metricInput } from "./backup";
import {
  businessDateSchema,
  entityIdSchema,
  utcInstantSchema,
} from "./scalars";
import { checkEdges, indexTasks } from "./task";
const handle = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
const title = z.string().trim().min(1).max(200);
const details = z.string().trim().max(5000).nullable().default(null);
export const maxPlanText = 200_000;
export const routePlanSchema = z.strictObject({
  format: z.literal("learning-plan-v1"),
  project: z
    .strictObject({
      title,
      description: details,
      goal: details,
      startDate: businessDateSchema.nullable().default(null),
      targetDate: businessDateSchema.nullable().default(null),
    })
    .refine(
      (p) => !p.startDate || !p.targetDate || p.startDate <= p.targetDate,
      { path: ["targetDate"], message: "项目日期倒置" },
    ),
  tasks: z
    .array(
      z.strictObject({
        key: handle,
        parent: handle.nullable().default(null),
        title,
        kind: z.enum(["STAGE", "TASK", "MILESTONE"]).default("TASK"),
        description: details,
        minutes: z.int().min(0).max(1440).nullable().default(null),
        dueAt: utcInstantSchema.nullable().default(null),
      }),
    )
    .min(1)
    .max(300),
  metrics: z.array(metricInput).max(20).default([]),
  dependencies: z
    .array(z.strictObject({ task: handle, requires: handle }))
    .max(1000)
    .default([]),
});
export type RoutePlan = z.output<typeof routePlanSchema>;
export function parseRoutePlan(text: string) {
  if (text.length > maxPlanText) throw Error("路线 JSON 最长 200,000 字符");
  let input: unknown;
  try {
    input = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("路线 JSON 无法读取，请粘贴有效的 JSON 对象");
  }
  const format = routePlanSchema.safeParse(input);
  if (!format.success) {
    const issue = format.error.issues[0];
    throw Error((issue.path.join(".") || "JSON") + "：" + issue.message);
  }
  const plan = format.data;
  if (plan.metrics.filter((m) => m.isPrimary).length > 1)
    throw Error("metrics：最多选择一个主指标");
  const names = new Set<string>();
  for (const [index, metric] of plan.metrics.entries()) {
    const name = metric.name.normalize("NFKC").toLowerCase();
    if (names.has(name)) throw Error("metrics." + index + ".name：名称重复");
    names.add(name);
  }
  const pseudoId = (i: number) =>
    entityIdSchema.parse(
      "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
    );
  const keys = new Map(plan.tasks.map((t, i) => [t.key, pseudoId(i + 1)]));
  if (keys.size !== plan.tasks.length) {
    const seen = new Set<string>();
    for (const [i, t] of plan.tasks.entries()) {
      if (seen.has(t.key)) throw Error("tasks." + i + ".key：任务键重复");
      seen.add(t.key);
    }
  }
  const projectId = pseudoId(0);
  const nodes = plan.tasks.map((t, i) => {
    const parentId = t.parent === null ? null : keys.get(t.parent);
    if (parentId === undefined)
      throw Error("tasks." + i + ".parent：父任务不存在");
    return {
      id: keys.get(t.key)!,
      parentId,
      title: t.title,
      projectId,
      deletedAt: null,
      archivedAt: null,
      executionMode: "ONCE" as const,
      status: "TODO" as const,
    };
  });
  indexTasks(nodes);
  const edges = plan.dependencies.map((entry, index) => {
    const nodeId = keys.get(entry.task),
      prerequisiteNodeId = keys.get(entry.requires);
    if (!nodeId || !prerequisiteNodeId)
      throw Error("dependencies." + index + "：前置任务不存在");
    return {
      nodeId,
      prerequisiteNodeId,
      projectId,
      deletedAt: null,
    };
  });
  checkEdges(nodes, edges);
  const graph = new Map(
    nodes.map((n) => [
      n.id,
      new Set(
        edges.filter((e) => e.nodeId === n.id).map((e) => e.prerequisiteNodeId),
      ),
    ]),
  );
  for (const n of nodes) if (n.parentId) graph.get(n.parentId)!.add(n.id);
  const done = new Set<typeof projectId>();
  function verify(key: typeof projectId, active: Set<typeof projectId>) {
    if (done.has(key)) return;
    if (active.has(key))
      throw Error(
        "任务层级和前置关系形成执行环：" +
          nodes.find((n) => n.id === key)?.title,
      );
    active.add(key);
    for (const dep of graph.get(key)!) verify(dep, active);
    active.delete(key);
    done.add(key);
  }
  for (const node of nodes) verify(node.id, new Set());
  return plan;
}

export function routeJsonSchema() {
  return z.toJSONSchema(routePlanSchema, { io: "input" });
}
export const sampleRoute = {
  format: "learning-plan-v1",
  project: { title: "英语口语练习", goal: "连续四周练习常见情景对话" },
  tasks: [
    { key: "week1", title: "第一周：自我介绍", kind: "STAGE" },
    {
      key: "listen",
      parent: "week1",
      title: "听范例并记录常用短语",
      minutes: 20,
    },
    { key: "speak", parent: "week1", title: "录制两分钟自我介绍", minutes: 25 },
  ],
  metrics: [
    {
      name: "已完成练习",
      unit: "次",
      metricType: "COUNT",
      metricRole: "COMPLETION",
      inputMode: "MANUAL",
      aggregation: "SUM",
      targetValue: "8",
      isPrimary: true,
    },
  ],
  dependencies: [{ task: "speak", requires: "listen" }],
};
