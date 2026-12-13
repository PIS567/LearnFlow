import { z } from "zod";
import { categoryIcons, categoryMetricKinds } from "@learnflow/shared-types";
import type { LearningCategory } from "@learnflow/shared-types";
import { entityFields } from "./scalars";

export const categoryTemplateSchema = z.strictObject({
  version: z.literal(1),
  tasks: z.array(z.string().trim().min(1).max(120)).max(20),
  metric: z.strictObject({
    kind: z.enum(categoryMetricKinds),
    name: z.string().trim().min(1).max(80),
    unit: z.string().trim().min(1).max(20),
  }),
});
export const categoryInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  icon: z.enum(categoryIcons),
  template: categoryTemplateSchema,
});
export const categoryDtoSchema = z.strictObject({
  ...entityFields,
  ...categoryInputSchema.shape,
  slug: z.string().min(1).max(80),
  isSystem: z.boolean(),
  sortOrder: z.int().nonnegative(),
});
export type CategoryDto = z.output<typeof categoryDtoSchema>;
export function encodeCategory(entity: LearningCategory): CategoryDto {
  return categoryDtoSchema.parse({
    ...entity,
    version: entity.version.toString(),
  });
}
export function decodeCategory(input: unknown): LearningCategory {
  const dto = categoryDtoSchema.parse(input);
  return { ...dto, version: BigInt(dto.version) };
}
