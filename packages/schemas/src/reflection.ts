import { z } from "zod";
import { businessDateSchema, entityFields, entityIdSchema } from "./scalars";
export const reflectionKinds = [
  "day",
  "week",
  "month",
  "project",
  "goal",
] as const;
const id = entityIdSchema;
const date = businessDateSchema;
const text = z.string().trim().max(10000);
const count = z.int().nonnegative();
export const reflectionText = z.strictObject({
  gains: text,
  issues: text,
  improvement: text,
  next: text,
  thoughts: text,
});
export const reflectionScope = z
  .strictObject({
    kind: z.enum(reflectionKinds),
    start: date,
    end: date,
    projectId: id.nullable(),
    goalId: id.nullable(),
  })
  .refine(
    (r) =>
      (r.kind === "project") === !!r.projectId &&
      (r.kind === "goal") === !!r.goalId &&
      r.start <= r.end,
  );
const item = { id, name: z.string() };
const snapshot = z.strictObject({
  seconds: count,
  taskCount: count,
  recurringCount: count,
  planned: count,
  done: count,
  tracked: count,
  delayed: count,
  projects: z.array(z.strictObject({ ...item, seconds: count })),
  metrics: z.array(
    z.strictObject({
      ...item,
      value: z.string(),
      unit: z.string(),
      projectId: id,
      eventIds: z.array(id),
    }),
  ),
  goals: z.array(
    z.strictObject({ ...item, percent: z.number().finite().nullable() }),
  ),
  activityIds: z.array(id),
  taskIds: z.array(id),
  executionIds: z.array(id),
  planIds: z.array(id),
});
export const reflectionSchema = reflectionScope.safeExtend({
  ...entityFields,
  snapshot,
  text: reflectionText,
  scopeName: z.string().nullable(),
});
export type ReflectionScope = z.input<typeof reflectionScope>;
export type ReflectionText = z.input<typeof reflectionText>;
export type Reflection = z.output<typeof reflectionSchema>;
