import type { LearningProject, EntityId } from "@learnflow/shared-types";
import type { openWorkspace } from "./workspace";
export type Workspace = Awaited<ReturnType<typeof openWorkspace>>;
export const statusLabels = {
  DRAFT: "草稿",
  ACTIVE: "进行中",
  PAUSED: "已暂停",
  COMPLETED: "已完成",
  ARCHIVED: "已归档",
} satisfies Record<LearningProject["status"], string>;
export interface Filters {
  categories: EntityId[];
  statuses: LearningProject["status"][];
}
export function filterProjects(
  rows: LearningProject[],
  query: string,
  filters: Filters,
) {
  const term = query.trim().toLocaleLowerCase();
  return rows.filter(
    (p) =>
      p.title.toLocaleLowerCase().includes(term) &&
      (!filters.categories.length ||
        filters.categories.includes(p.categoryId)) &&
      (filters.statuses.length
        ? filters.statuses.includes(p.status)
        : p.status !== "ARCHIVED"),
  );
}
export function projectMessage(err: unknown) {
  switch (err instanceof Error ? err.message : "") {
    case "conflict":
      return "项目已被其他页面修改。请保留所需内容，关闭后重新打开最新版本。";
    case "archived":
      return "项目已归档，恢复后可编辑。";
    case "missing-category":
      return "所选类别不可用，请选择本空间的类别。";
    case "missing-project":
      return "项目已移除，请返回列表。";
    default:
      return "未能保存到本机，请检查浏览器存储空间后重试。";
  }
}
