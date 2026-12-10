import type { WorkspaceEntity } from "./index";
export const categoryIcons = [
  "book",
  "languages",
  "exam",
  "course",
  "code",
  "tools",
  "research",
  "music",
  "shapes",
] as const;
export type CategoryIcon = (typeof categoryIcons)[number];
export const categoryMetricKinds = ["COUNT", "DURATION"] as const;
export type CategoryTemplate = {
  version: 1;
  tasks: string[];
  metric: {
    kind: (typeof categoryMetricKinds)[number];
    name: string;
    unit: string;
  };
};
export interface CategoryInput {
  name: string;
  color: string;
  icon: CategoryIcon;
  template: CategoryTemplate;
}
export interface LearningCategory extends CategoryInput, WorkspaceEntity {
  slug: string;
  isSystem: boolean;
  sortOrder: number;
}
