import {
  categoryInputSchema,
  categoryTemplateSchema,
} from "@learnflow/schemas";
import type {
  CategoryIcon,
  CategoryInput,
  EntityId,
  LearningCategory,
  UtcInstant,
  WorkspaceId,
} from "@learnflow/shared-types";
import type { ProjectStorage, ProjectTransaction } from "@learnflow/storage";

export interface CategoryEnvironment {
  newId(): EntityId;
  now(): UtcInstant;
}
type Preset = [
  slug: string,
  name: string,
  icon: CategoryIcon,
  color: string,
  metricName: string,
  unit: string,
  firstTask: string,
];
const presets: readonly Preset[] = [
  ["reading", "阅读", "book", "#5063AA", "已读页数", "页", "选定阅读章节"],
  [
    "language",
    "语言",
    "languages",
    "#267C76",
    "口语练习时长",
    "分钟",
    "选定练习话题",
  ],
  ["exam", "考试", "exam", "#A26938", "完成题数", "题", "整理练习题"],
  ["course", "课程", "course", "#775AA6", "完成章节", "章", "浏览课程大纲"],
  ["programming", "编程", "code", "#356EA3", "完成练习", "项", "准备开发环境"],
  ["skill", "技能", "tools", "#897138", "练习时长", "分钟", "选择练习内容"],
  ["academic", "学术", "research", "#3A7770", "阅读文献", "篇", "确定研究问题"],
  ["interest", "兴趣", "music", "#A45670", "练习次数", "次", "确定本次主题"],
  ["other", "其他", "shapes", "#656D80", "完成数量", "项", "确定学习目标"],
];
export function matchesPreset(category: LearningCategory) {
  const preset = presets[category.sortOrder];
  if (!preset) return false;
  const [slug, name, icon, color, metricName, unit, task] = preset;
  const { metric, tasks } = category.template;
  return (
    category.slug === slug &&
    category.name === name &&
    category.icon === icon &&
    category.color === color &&
    metric.name === metricName &&
    metric.unit === unit &&
    metric.kind === (unit === "分钟" ? "DURATION" : "COUNT") &&
    tasks.length === 1 &&
    tasks[0] === task
  );
}
export const presetCount = presets.length;
export async function seedCategories(
  tx: ProjectTransaction,
  workspaceId: WorkspaceId,
  env: CategoryEnvironment,
) {
  const existing = await tx.categories.list();
  const now = env.now();
  for (const [
    sortOrder,
    [slug, name, icon, color, metricName, unit, firstTask],
  ] of presets.entries()) {
    const found = existing.find((c) => c.slug === slug);
    if (found) {
      if (!found.isSystem) throw new CategoryError("reserved-slug");
      continue;
    }
    await tx.categories.put(
      {
        id: env.newId(),
        workspaceId,
        version: 1n,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        isSystem: true,
        sortOrder,
        slug,
        name,
        icon,
        color,
        template: {
          version: 1,
          tasks: [firstTask],
          metric: {
            kind: unit === "分钟" ? "DURATION" : "COUNT",
            name: metricName,
            unit,
          },
        },
      },
      null,
    );
  }
}
export function snapshotTemplate(category: LearningCategory) {
  return categoryTemplateSchema.parse(category.template);
}
export class CategoryError extends Error {
  constructor(
    readonly code:
      | "duplicate-name"
      | "read-only"
      | "missing"
      | "reserved-slug"
      | "invalid-template",
  ) {
    super(code);
  }
}
function validateInput(input: CategoryInput) {
  const result = categoryInputSchema.safeParse(input);
  if (!result.success) throw new CategoryError("invalid-template");
  return result.data;
}
export function nameKey(name: string) {
  return name.normalize("NFKC").toLowerCase();
}
async function checkName(
  tx: ProjectTransaction,
  name: string,
  exclude?: EntityId,
) {
  if (
    (await tx.categories.list()).some(
      (c) => c.id !== exclude && nameKey(c.name) === nameKey(name),
    )
  )
    throw new CategoryError("duplicate-name");
}
export class CategoryService {
  constructor(
    private readonly storage: ProjectStorage,
    private readonly space: WorkspaceId,
    private readonly env: CategoryEnvironment,
  ) {}
  async list() {
    const rows = await this.storage.transaction(this.space, (tx) =>
      tx.categories.list(),
    );
    return rows.sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  }
  async create(id: EntityId, input: CategoryInput) {
    const data = validateInput(input);
    return this.storage.transaction(this.space, async (tx) => {
      await checkName(tx, data.name);
      const now = this.env.now();
      const category = {
        ...data,
        id,
        workspaceId: this.space,
        version: 1n,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        slug: "custom-" + id,
        isSystem: false,
        sortOrder: presets.length,
      };
      await tx.categories.put(category, null);
      return category;
    });
  }
  async update(id: EntityId, expectedVersion: bigint, input: CategoryInput) {
    const data = validateInput(input);
    return this.storage.transaction(this.space, async (tx) => {
      const current = await tx.categories.get(id);
      if (!current) throw new CategoryError("missing");
      if (current.isSystem) throw new CategoryError("read-only");
      await checkName(tx, data.name, id);
      const category = {
        ...current,
        ...data,
        updatedAt: this.env.now(),
        version: expectedVersion + 1n,
      };
      await tx.categories.put(category, expectedVersion);
      return category;
    });
  }
}
