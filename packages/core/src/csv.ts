import { businessDateSchema, type Backup } from "@learnflow/schemas";
import type { WorkspaceId } from "@learnflow/shared-types";
import type { BackupStorage } from "@learnflow/storage";
import { businessDay } from "./timer";

export const csvCollections = {
  projects: "学习项目",
  nodes: "学习任务",
  activities: "学习活动",
  logs: "学习日志",
  sessions: "计时记录",
  metrics: "学习指标",
  events: "进度事件",
  goals: "目标",
  goalProjects: "目标项目关联",
  recurrenceRules: "周期规则",
  recurringExecutions: "周期执行",
  planItems: "每日计划",
  reflections: "学习复盘",
} as const;
export type CsvCollection = keyof typeof csvCollections;
type Cell = string | number | boolean | null | undefined;
type CsvTable = { columns: string[]; rows: Cell[][] };
export function encodeCsv(columns: string[], rows: Cell[][]) {
  function field(cell: Cell) {
    let encoded = String(cell ?? "");
    let head = 0;
    while (head < encoded.length && encoded.charCodeAt(head) <= 32) head++;
    if (
      typeof cell === "string" &&
      (/^[\s]*[=+\-@＝＋－＠]/u.test(encoded.slice(head)) ||
        /^[\t\r\n]/.test(encoded))
    )
      encoded = "'" + encoded;
    return '"' + encoded.replaceAll('"', '""') + '"';
  }
  return (
    "\uFEFF" +
    [columns, ...rows].map((row) => row.map(field).join(",")).join("\r\n") +
    "\r\n"
  );
}
function select<K extends CsvCollection>(
  rows: Backup["data"][K],
  fields: [string, (row: Backup["data"][K][number]) => Cell][],
  date: (row: Backup["data"][K][number]) => string,
  from?: string,
  until?: string,
): CsvTable {
  return {
    columns: fields.map(([label]) => label),
    rows: (rows as Backup["data"][K][number][])
      .filter(
        (r) =>
          !r.deletedAt &&
          (!from || date(r) >= from) &&
          (!until || date(r) <= until),
      )
      .sort(
        (a, b) => date(a).localeCompare(date(b)) || a.id.localeCompare(b.id),
      )
      .map((r) => fields.map(([, read]) => read(r))),
  };
}
export class CsvService {
  constructor(
    private storage: BackupStorage,
    private space: WorkspaceId,
  ) {}
  async download(collection: CsvCollection, start?: string, end?: string) {
    const first = start ? businessDateSchema.parse(start) : undefined;
    const last = end ? businessDateSchema.parse(end) : undefined;
    if (first && last && first > last) throw Error("结束日期早于开始日期");
    const data = await this.storage.snapshot(this.space);
    function table<K extends CsvCollection>(
      name: K,
      columns: [string, (row: Backup["data"][K][number]) => Cell][],
      date: (row: Backup["data"][K][number]) => string = (r) =>
        businessDay(r.createdAt),
    ) {
      return select<K>(
        data[name],
        [["ID", (r) => r.id], ...columns],
        date,
        first,
        last,
      );
    }
    const handlers: Record<CsvCollection, () => CsvTable> = {
      projects: () =>
        table("projects", [
          ["名称", (r) => r.title],
          ["类别 ID", (r) => r.categoryId],
          ["目标", (r) => r.goal],
          ["描述", (r) => r.description],
          ["状态", (r) => r.status],
          ["优先级", (r) => r.priority],
          ["开始日", (r) => r.startDate],
          ["截止日", (r) => r.targetDate],
          ["创建时刻 UTC", (r) => r.createdAt],
        ]),
      nodes: () =>
        table("nodes", [
          ["项目 ID", (r) => r.projectId],
          ["父任务 ID", (r) => r.parentId],
          ["名称", (r) => r.title],
          ["节点类型", (r) => r.nodeType],
          ["状态", (r) => r.status],
          ["执行模式", (r) => r.executionMode],
          ["预计分钟", (r) => r.estimatedMinutes],
          ["截止时刻 UTC", (r) => r.dueAt],
          ["完成时刻 UTC", (r) => r.completedAt],
          ["创建时刻 UTC", (r) => r.createdAt],
        ]),
      activities: () =>
        table(
          "activities",
          [
            ["日期", (r) => r.logDate],
            ["项目 ID", (r) => r.projectId],
            ["用时秒数", (r) => r.durationSeconds],
            ["学习内容", (r) => r.content],
            ["备注", (r) => r.memo],
            ["来源", (r) => r.source],
            ["计时 ID", (r) => r.sourceSessionId],
            ["开始时刻 UTC", (r) => r.startedAt],
            ["结束时刻 UTC", (r) => r.endedAt],
          ],
          (r) => r.logDate,
        ),
      logs: () =>
        table(
          "logs",
          [
            ["日期", (r) => r.logDate],
            ["项目 ID", (r) => r.projectId],
            ["活动 ID", (r) => r.activityId],
            ["学习内容", (r) => r.content],
            ["成果", (r) => r.learnedContent],
            ["问题", (r) => r.blockers],
            ["下一步", (r) => r.nextStep],
            ["自评", (r) => r.mastery],
          ],
          (r) => r.logDate,
        ),
      sessions: () =>
        table(
          "sessions",
          [
            ["项目 ID", (r) => r.projectId],
            ["任务 ID", (r) => r.nodeId],
            ["开始时刻 UTC", (r) => r.startedAt],
            ["结束时刻 UTC", (r) => r.endedAt],
            ["有效秒数", (r) => r.durationSeconds],
            ["暂停秒数", (r) => r.pausedSeconds],
            ["计时方式", (r) => r.timerMode],
            ["阶段", (r) => r.phase],
            ["状态", (r) => r.status],
          ],
          (r) => businessDay(r.startedAt),
        ),
      metrics: () =>
        table("metrics", [
          ["项目 ID", (r) => r.projectId],
          ["名称", (r) => r.name],
          ["单位", (r) => r.unit],
          ["目标值", (r) => r.targetValue],
          ["计量方式", (r) => r.aggregation],
          ["指标类型", (r) => r.metricType],
          ["角色", (r) => r.metricRole],
          ["主指标", (r) => r.isPrimary],
          ["创建时刻 UTC", (r) => r.createdAt],
        ]),
      events: () =>
        table(
          "events",
          [
            ["项目 ID", (r) => r.projectId],
            ["任务 ID", (r) => r.nodeId],
            ["指标 ID", (r) => r.metricId],
            ["所记数值", (r) => r.value],
            ["操作", (r) => r.operation],
            ["发生时刻 UTC", (r) => r.occurredAt],
            ["备注", (r) => r.note],
          ],
          (r) => businessDay(r.occurredAt),
        ),
      goals: () =>
        table(
          "goals",
          [
            ["名称", (r) => r.name],
            ["描述", (r) => r.description],
            ["父目标 ID", (r) => r.parentGoalId],
            ["类别 ID", (r) => r.categoryId],
            ["周期", (r) => r.periodType],
            ["开始日", (r) => r.startDate],
            ["截止日", (r) => r.dueDate],
            ["优先级", (r) => r.priority],
            ["状态", (r) => r.status],
            ["方式", (r) => r.mode],
            ["单位", (r) => r.unit],
            [
              "手填当前值",
              (r) => (r.mode === "MANUAL" ? r.currentValue : null),
            ],
            ["目标值", (r) => r.targetValue],
            ["创建时刻 UTC", (r) => r.createdAt],
            ["归档时刻 UTC", (r) => r.archivedAt],
          ],
          (r) => r.startDate,
        ),
      goalProjects: () =>
        table("goalProjects", [
          ["目标 ID", (r) => r.goalId],
          ["项目 ID", (r) => r.projectId],
          ["指标 ID", (r) => r.metricId],
          ["创建时刻 UTC", (r) => r.createdAt],
        ]),
      recurrenceRules: () =>
        table(
          "recurrenceRules",
          [
            ["任务 ID", (r) => r.taskId],
            ["项目 ID", (r) => r.projectId],
            ["生效日", (r) => r.effectiveOn],
            ["结束日", (r) => r.endsOn],
            ["时区", (r) => r.timeZone],
            ["方式", (r) => r.mode],
            ["频率", (r) => r.frequency],
            ["间隔天数", (r) => r.interval],
            ["星期", (r) => r.weekdays.join(",")],
            ["目标次数", (r) => r.count],
            ["暂停", (r) => r.paused],
          ],
          (r) => r.effectiveOn,
        ),
      recurringExecutions: () =>
        table(
          "recurringExecutions",
          [
            ["任务 ID", (r) => r.taskId],
            ["项目 ID", (r) => r.projectId],
            ["规则 ID", (r) => r.ruleId],
            ["活动 ID", (r) => r.activityId],
            ["周期开始日", (r) => r.periodStart],
            ["计入日", (r) => r.creditDate],
            ["执行时刻 UTC", (r) => r.occurredAt],
          ],
          (r) => r.creditDate,
        ),
      planItems: () =>
        table(
          "planItems",
          [
            ["项目 ID", (r) => r.projectId],
            ["任务 ID", (r) => r.taskId],
            ["名称", (r) => r.title],
            ["计划日", (r) => r.date],
            ["顺序", (r) => r.position],
            ["预计分钟", (r) => r.minutes],
            ["必做", (r) => r.required],
            ["优先级", (r) => r.priority],
            ["状态", (r) => r.status],
            ["来源", (r) => r.source],
            ["改期日", (r) => r.movedTo],
            ["原计划项 ID", (r) => r.movedFromId],
          ],
          (r) => r.date,
        ),
      reflections: () =>
        table(
          "reflections",
          [
            ["范围类型", (r) => r.kind],
            ["范围名称", (r) => r.scopeName],
            ["开始日", (r) => r.start],
            ["结束日", (r) => r.end],
            ["项目 ID", (r) => r.projectId],
            ["目标 ID", (r) => r.goalId],
            ["快照", (r) => JSON.stringify(r.snapshot)],
            ["收获", (r) => r.text.gains],
            ["问题", (r) => r.text.issues],
            ["改进", (r) => r.text.improvement],
            ["下阶段", (r) => r.text.next],
            ["感想", (r) => r.text.thoughts],
          ],
          (r) => r.end,
        ),
    };
    if (!Object.hasOwn(handlers, collection)) throw Error("未知导出数据类型");
    const result = handlers[collection]();
    return {
      filename: "learnflow-" + collection + ".csv",
      text: encodeCsv(result.columns, result.rows),
    };
  }
}
