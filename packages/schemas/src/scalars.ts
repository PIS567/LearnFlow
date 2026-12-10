import { z } from "zod";
import type {
  EntityId,
  WorkspaceId,
  UtcInstant,
  BusinessDate,
  DurationSeconds,
  DecimalValue,
} from "@learnflow/shared-types";
export const entityIdSchema = z
  .uuid()
  .toLowerCase()
  .transform((v) => v as EntityId);
export const workspaceIdSchema = z
  .uuid()
  .toLowerCase()
  .transform((v) => v as WorkspaceId);
export const utcInstantSchema = z.iso
  .datetime({ precision: 3 })
  .transform((v) => v as UtcInstant);
export const businessDateSchema = z.iso
  .date()
  .transform((v) => v as BusinessDate);
export const durationSecondsSchema = z
  .number()
  .int()
  .nonnegative()
  .transform((v) => v as DurationSeconds);
export const decimalValueSchema = z
  .string()
  .regex(/^-?(0|[1-9]\d{0,11})(\.\d{1,4})?$/)
  .transform((v) => v as DecimalValue);
export const revisionStringSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((v) => v.length < 19 || v <= "9223372036854775807");
export const entityFields = {
  id: entityIdSchema,
  workspaceId: workspaceIdSchema,
  createdAt: utcInstantSchema,
  updatedAt: utcInstantSchema,
  deletedAt: utcInstantSchema.nullable(),
  version: revisionStringSchema,
};
