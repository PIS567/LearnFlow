import { z } from "zod";
import {
  businessDateSchema,
  decimalValueSchema,
  entityFields,
  entityIdSchema,
  revisionStringSchema,
  utcInstantSchema,
} from "./scalars";

export const goalPeriods = ["YEAR", "QUARTER", "MONTH"] as const;
export const goalModes = ["MANUAL", "METRIC", "CHILDREN", "PROJECTS"] as const;
const goalStatuses = ["ACTIVE", "PAUSED", "DONE"] as const;
const id = entityIdSchema;
const value = decimalValueSchema.refine((v) => Number(v) >= 0);
const fields = {
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000),
  categoryId: id.nullable(),
  periodType: z.enum(goalPeriods),
  startDate: businessDateSchema,
  dueDate: businessDateSchema,
  parentGoalId: id.nullable(),
  priority: z.int().min(0).max(4),
  mode: z.enum(goalModes),
  targetValue: value.nullable(),
  currentValue: value,
  unit: z.string().trim().max(32),
  metricId: id.nullable(),
  weight: z.int().min(1).max(10000).nullable(),
};
export const goalInput = z
  .strictObject(fields)
  .refine((g) => g.startDate <= g.dueDate, {
    path: ["dueDate"],
    message: "截止日期早于开始日期",
  })
  .refine((g) => g.targetValue === null || Number(g.targetValue) > 0, {
    path: ["targetValue"],
    message: "目标值必须大于零",
  })
  .refine((g) => g.mode === "METRIC" || g.metricId === null, {
    path: ["metricId"],
  });
export const goalSchema = goalInput
  .safeExtend({
    ...entityFields,
    status: z.enum(goalStatuses),
    completedAt: utcInstantSchema.nullable(),
    archivedAt: utcInstantSchema.nullable(),
  })
  .refine((g) => (g.status === "DONE") === !!g.completedAt);
export const goalProjectSchema = z.strictObject({
  ...entityFields,
  goalId: id,
  projectId: id,
  metricId: id.nullable(),
});
export const goalHistorySchema = z.strictObject({
  ...entityFields,
  goalId: id,
  goalVersion: revisionStringSchema,
  action: z.enum([
    "创建",
    "编辑",
    "暂停",
    "继续",
    "完成",
    "归档",
    "恢复",
    "删除",
    "关联项目",
    "解除关联",
    "父目标删除",
  ]),
  percent: z.number().finite().nullable(),
  actual: z.string().nullable(),
  unit: z.string(),
});
export type GoalInput = z.input<typeof goalInput>;
export type Goal = z.output<typeof goalSchema>;
export type GoalProject = z.output<typeof goalProjectSchema>;
export type GoalHistory = z.output<typeof goalHistorySchema>;

export function validGoalParent(child: Goal, parent: Goal | undefined) {
  return (
    !!parent &&
    !parent.deletedAt &&
    goalPeriods.indexOf(parent.periodType) <
      goalPeriods.indexOf(child.periodType) &&
    parent.startDate <= child.startDate &&
    child.dueDate <= parent.dueDate
  );
}
