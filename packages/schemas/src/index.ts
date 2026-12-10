import { z } from "zod";
import { projectStatuses } from "@learnflow/shared-types";
import type { LearningProject } from "@learnflow/shared-types";
import { entityFields, entityIdSchema, businessDateSchema } from "./scalars";
export * from "./scalars";
export * from "./category";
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
