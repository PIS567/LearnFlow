import { z } from "zod";
import {
  businessDateSchema,
  entityFields,
  entityIdSchema,
  utcInstantSchema,
} from "./scalars";
const id = entityIdSchema;
export const recurrenceFrequency = [
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "INTERVAL",
] as const;
export const zoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return !/^[+-]/.test(value);
    } catch {
      return false;
    }
  }, "时区无效");
export const recurrenceInput = z
  .strictObject({
    mode: z.enum(["FIXED", "FLEXIBLE"]),
    frequency: z.enum(recurrenceFrequency),
    interval: z.int().min(1).max(366),
    weekdays: z
      .array(z.int().min(1).max(7))
      .max(7)
      .refine((days) => new Set(days).size === days.length),
    count: z.int().min(1).max(365),
    effectiveOn: businessDateSchema,
    endsOn: businessDateSchema.nullable(),
    timeZone: zoneSchema,
    paused: z.boolean(),
  })
  .refine((r) => !r.endsOn || r.endsOn >= r.effectiveOn, { path: ["endsOn"] })
  .refine(
    (r) =>
      r.mode === "FLEXIBLE" ||
      r.frequency !== "WEEKLY" ||
      r.weekdays.length > 0,
    { path: ["weekdays"] },
  );
export const recurrenceRule = recurrenceInput.safeExtend({
  ...entityFields,
  taskId: id,
  projectId: id,
  deletedAt: z.null(),
});
export const recurringExecution = z.strictObject({
  ...entityFields,
  taskId: id,
  projectId: id,
  ruleId: id,
  creditDate: businessDateSchema,
  periodStart: businessDateSchema,
  occurredAt: utcInstantSchema,
  activityId: id.nullable(),
});
export type RecurrenceInput = z.input<typeof recurrenceInput>;
export type RecurrenceRule = z.output<typeof recurrenceRule>;
export type RecurringExecution = z.output<typeof recurringExecution>;
