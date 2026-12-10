import { z } from "zod";
import { projectStatuses } from "@learnflow/shared-types";
import type {
  EntityId,
  WorkspaceId,
  UtcInstant,
  BusinessDate,
  DurationSeconds,
  DecimalValue,
  LearningProject,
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
export const projectDtoSchema = z.strictObject({
  ...entityFields,
  categoryId: entityIdSchema,
  createdBy: entityIdSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().nullable(),
  goal: z.string().nullable(),
  status: z.enum(projectStatuses),
  priority: z.int().min(-32768).max(32767),
  startDate: businessDateSchema.nullable(),
  targetDate: businessDateSchema.nullable(),
  tags: z.array(z.string()),
  settings: z.record(z.string(), z.json()),
});
export type ProjectDto = z.output<typeof projectDtoSchema>;
export function encodeProject(project: LearningProject): ProjectDto {
  return projectDtoSchema.parse({
    ...project,
    version: project.version.toString(),
  });
}
export function decodeProject(input: unknown): LearningProject {
  const dto = projectDtoSchema.parse(input);
  return { ...dto, version: BigInt(dto.version) };
}
