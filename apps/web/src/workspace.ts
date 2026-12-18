import { resolveInstallation } from "./theme";
import { ref } from "vue";
import {
  BackupService,
  GoalService,
  RecurringService,
  BudgetService,
  PlannerService,
  AnalysisService,
  ReflectionService,
  CsvService,
  RouteImportService,
  MetricService,
  OverviewService,
  JournalService,
  TimerService,
  ProgressService,
  LearningService,
  TaskService,
  CategoryService,
  ProjectService,
  seedCategories,
} from "@learnflow/core";
import { entityIdSchema, utcInstantSchema } from "@learnflow/schemas";
import { DexieStorage } from "@learnflow/storage/dexie";
export const newId = () => entityIdSchema.parse(crypto.randomUUID());
const environment = {
  newId,
  now: () => utcInstantSchema.parse(new Date().toISOString()),
};
export const databaseNotice = ref("");
export const reloadWorkspace = () => location.reload();
const storage = new DexieStorage(undefined, (state) => {
  databaseNotice.value = {
    ready: "",
    blocked:
      "本机数据库升级正在等待。请关闭其他 LearnFlow 标签页，升级将自动继续。",
    failed:
      "无法打开或升级本机数据库。请关闭其他标签页并检查可用空间，再刷新重试。请勿清除网站数据。",
    outdated: "其他页面正在更新数据库，请刷新后继续。",
  }[state];
});
export async function openWorkspace() {
  const identity = await storage.initialize((tx, local) =>
    seedCategories(tx, local.workspaceId, environment),
  );
  resolveInstallation(identity.organicDefault);
  return {
    csv: new CsvService(storage, identity.workspaceId),
    routeImport: new RouteImportService(storage, identity, environment),
    goals: new GoalService(storage, identity.workspaceId, environment),
    recurring: new RecurringService(storage, identity.workspaceId, environment),
    budget: new BudgetService(storage, identity.workspaceId, environment),
    planner: new PlannerService(storage, identity.workspaceId, environment),
    analysis: new AnalysisService(storage, identity.workspaceId, environment),
    reflections: new ReflectionService(
      storage,
      identity.workspaceId,
      environment,
    ),
    timer: new TimerService(storage, identity.workspaceId, environment),
    journal: new JournalService(storage, identity.workspaceId, environment),
    overview: new OverviewService(storage, identity.workspaceId, environment),
    metrics: new MetricService(storage, identity.workspaceId, environment),
    progress: new ProgressService(storage, identity.workspaceId, environment),
    learning: new LearningService(storage, identity.workspaceId, environment),
    tasks: new TaskService(storage, identity.workspaceId, environment),
    backup: new BackupService(storage, identity.workspaceId, environment.now),
    categories: new CategoryService(storage, identity.workspaceId, environment),
    projects: new ProjectService(storage, identity, environment.now),
  };
}
export async function openCategories() {
  return (await openWorkspace()).categories;
}
