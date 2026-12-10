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
export const editableStatusSchema = projectDtoSchema.shape.status.exclude([
  "ARCHIVED",
]);
const projectForm = projectDtoSchema
  .pick({
    categoryId: true,
    title: true,
    description: true,
    goal: true,
    priority: true,
    startDate: true,
    targetDate: true,
    tags: true,
  })
  .extend({
    status: editableStatusSchema,
    attributes: projectDtoSchema.shape.settings,
  });
export const projectPatchSchema = projectForm.partial();
export const projectInputSchema = projectForm
  .extend({
    description: projectForm.shape.description.default(null),
    goal: projectForm.shape.goal.default(null),
    priority: projectForm.shape.priority.default(0),
    startDate: projectForm.shape.startDate.default(null),
    targetDate: projectForm.shape.targetDate.default(null),
    tags: projectForm.shape.tags.default([]),
    status: editableStatusSchema.default("ACTIVE"),
    attributes: projectForm.shape.attributes.default({}),
  })
  .refine((v) => !v.startDate || !v.targetDate || v.targetDate >= v.startDate, {
    path: ["targetDate"],
    message: "目标日期不能早于起始日期。",
  });
export type ProjectInput = z.input<typeof projectInputSchema>;
export type ProjectPatch = z.input<typeof projectPatchSchema>;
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
