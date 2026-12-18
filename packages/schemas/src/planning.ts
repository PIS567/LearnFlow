import { z } from "zod";
import { businessDateSchema, entityFields, entityIdSchema } from "./scalars";
const date = businessDateSchema;
const id = entityIdSchema;
export const dayMinutes = z.int().min(0).max(1440);
const budgetValue = dayMinutes.nullable();
export const budgetWeek = z.tuple([
  budgetValue,
  budgetValue,
  budgetValue,
  budgetValue,
  budgetValue,
  budgetValue,
  budgetValue,
]);
export const budgetTemplate = z.strictObject({
  ...entityFields,
  effectiveOn: date,
  minutes: budgetWeek,
  deletedAt: z.null(),
});
export const budgetOverride = z.strictObject({
  ...entityFields,
  date,
  minutes: budgetValue,
});
export const planFields = z.strictObject({
  minutes: dayMinutes,
  required: z.boolean(),
  priority: z.int().min(0).max(4),
});
export const planStates = [
  "PLANNED",
  "DONE",
  "CANCELLED",
  "MOVED",
  "OVERDUE",
] as const;
export const planItem = planFields
  .extend({
    ...entityFields,
    date,
    taskId: id,
    projectId: id,
    title: z.string().min(1).max(200),
    position: z.int().nonnegative(),
    status: z.enum(planStates),
    source: z.enum(["MANUAL", "RECOMMENDED", "MOVED"]),
    movedFromId: id.nullable(),
    movedTo: date.nullable(),
    deletedAt: z.null(),
  })
  .refine(
    (p) =>
      (p.status === "MOVED") === !!p.movedTo &&
      (p.source === "MOVED") === !!p.movedFromId &&
      (!p.movedTo || p.movedTo > p.date),
  );
export type BudgetWeek = z.output<typeof budgetWeek>;
export type BudgetTemplate = z.output<typeof budgetTemplate>;
export type BudgetOverride = z.output<typeof budgetOverride>;
export type PlanFields = z.output<typeof planFields>;
export type PlanItem = z.output<typeof planItem>;
