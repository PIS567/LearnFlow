import type {
  CategoryId,
  CategoryPreset,
  FocusSession,
  MetricMode,
  ProgressLog,
  ProjectStatus,
  Task,
} from "./types";

export const CATEGORIES: readonly CategoryPreset[] = [
  {
    id: "reading",
    name: "阅读",
    color: "#5063AA",
    defaultMetricName: "已读页数",
    defaultUnit: "页",
    defaultMode: "SUM",
  },
  {
    id: "course",
    name: "课程",
    color: "#775AA6",
    defaultMetricName: "完成章节",
    defaultUnit: "章",
    defaultMode: "SUM",
  },
  {
    id: "exam",
    name: "考试",
    color: "#A26938",
    defaultMetricName: "模考分数",
    defaultUnit: "分",
    defaultMode: "LATEST",
  },
  {
    id: "language",
    name: "语言",
    color: "#267C76",
    defaultMetricName: "练习次数",
    defaultUnit: "次",
    defaultMode: "SUM",
  },
  {
    id: "programming",
    name: "编程",
    color: "#356EA3",
    defaultMetricName: "完成练习",
    defaultUnit: "题",
    defaultMode: "SUM",
  },
  {
    id: "skill",
    name: "技能",
    color: "#897138",
    defaultMetricName: "练习次数",
    defaultUnit: "次",
    defaultMode: "SUM",
  },
  {
    id: "academic",
    name: "学术",
    color: "#3A7770",
    defaultMetricName: "阅读文献",
    defaultUnit: "篇",
    defaultMode: "SUM",
  },
  {
    id: "other",
    name: "其他",
    color: "#656D80",
    defaultMetricName: "完成进度",
    defaultUnit: "项",
    defaultMode: "SUM",
  },
];

export const CATEGORY_MAP: Record<CategoryId, CategoryPreset> =
  Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<
    CategoryId,
    CategoryPreset
  >;

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  ACTIVE: "进行中",
  COMPLETED: "已完成",
  ARCHIVED: "已归档",
};

export const METRIC_MODE_LABELS: Record<MetricMode, string> = {
  SUM: "累计相加",
  LATEST: "取最新值",
  MAX: "取最高值",
};

export function getCategoryPreset(id: CategoryId): CategoryPreset {
  return CATEGORY_MAP[id] ?? CATEGORY_MAP.other;
}

export function formatNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(2)));
}

export function computeMetricValue(
  mode: MetricMode,
  logs: readonly ProgressLog[],
): number | null {
  const numericLogs = logs.filter(
    (log): log is ProgressLog & { value: number } =>
      typeof log.value === "number" && Number.isFinite(log.value),
  );
  if (mode === "SUM") {
    const sum = numericLogs.reduce((acc, log) => acc + log.value, 0);
    return Number(sum.toFixed(4));
  }
  if (numericLogs.length === 0) return null;
  if (mode === "LATEST") {
    const latest = [...numericLogs].sort(
      (a, b) => b.createdAt - a.createdAt,
    )[0];
    return latest.value;
  }
  return Math.max(...numericLogs.map((log) => log.value));
}

export function computeProgressPercent(
  current: number | null,
  target: number | null,
): number | null {
  if (
    current === null ||
    target === null ||
    !Number.isFinite(target) ||
    target <= 0
  ) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round((current / target) * 100)));
}

export function localDayKey(timestamp: number): string {
  const date = new Date(timestamp);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface TodayStats {
  focusSecondsToday: number;
  completedPomodorosToday: number;
  tasksDoneToday: number;
  streakDays: number;
}

export function computeTodayStats(
  sessions: readonly FocusSession[],
  tasks: readonly Task[],
  nowMs = Date.now(),
): TodayStats {
  const todayKey = localDayKey(nowMs);
  let focusSecondsToday = 0;
  let completedPomodorosToday = 0;
  const activeDays = new Set<string>();

  for (const session of sessions) {
    if (session.durationSeconds <= 0) continue;
    const day = localDayKey(session.endedAt);
    activeDays.add(day);
    if (day === todayKey) {
      focusSecondsToday += session.durationSeconds;
      if (session.mode === "POMODORO" && session.completed) {
        completedPomodorosToday += 1;
      }
    }
  }

  let tasksDoneToday = 0;
  for (const task of tasks) {
    if (
      task.done &&
      task.doneAt !== null &&
      localDayKey(task.doneAt) === todayKey
    ) {
      tasksDoneToday += 1;
    }
  }

  let streakDays = 0;
  const cursor = new Date(nowMs);
  cursor.setHours(12, 0, 0, 0);
  if (!activeDays.has(localDayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDays.has(localDayKey(cursor.getTime()))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    focusSecondsToday,
    completedPomodorosToday,
    tasksDoneToday,
    streakDays,
  };
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds} 秒`;
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} 分钟`;
  if (minutes === 0) return `${hours} 小时`;
  return `${hours} 小时 ${minutes} 分`;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0
    ? `${String(hours).padStart(2, "0")}:${mm}:${ss}`
    : `${mm}:${ss}`;
}

export function formatRelativeTime(
  timestamp: number,
  nowMs = Date.now(),
): string {
  const diffSec = Math.floor((nowMs - timestamp) / 1000);
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24 && localDayKey(timestamp) === localDayKey(nowMs)) {
    return `${diffHour} 小时前`;
  }
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
