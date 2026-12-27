export type CategoryId =
  | "reading"
  | "course"
  | "exam"
  | "language"
  | "programming"
  | "skill"
  | "academic"
  | "other";

export type MetricMode = "SUM" | "LATEST" | "MAX";

export type ProjectStatus = "ACTIVE" | "COMPLETED" | "ARCHIVED";

export type FocusMode = "POMODORO" | "COUNTDOWN" | "STOPWATCH";

export interface CategoryPreset {
  id: CategoryId;
  name: string;
  color: string;
  defaultMetricName: string;
  defaultUnit: string;
  defaultMode: MetricMode;
}

export interface Project {
  id: string;
  title: string;
  category: CategoryId;
  goal: string;
  status: ProjectStatus;
  metricName: string;
  metricUnit: string;
  metricMode: MetricMode;
  metricTarget: number | null;
  mastery: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  stage: string;
  done: boolean;
  doneAt: number | null;
  order: number;
  createdAt: number;
}

export interface ProgressLog {
  id: string;
  projectId: string;
  value: number | null;
  note: string;
  createdAt: number;
}

export interface FocusSession {
  id: string;
  projectId: string | null;
  taskId: string | null;
  mode: FocusMode;
  plannedMinutes: number | null;
  durationSeconds: number;
  completed: boolean;
  startedAt: number;
  endedAt: number;
}

export interface ParsedAiPlan {
  title: string;
  category: CategoryId;
  goal: string;
  metricName: string;
  metricUnit: string;
  metricMode: MetricMode;
  metricTarget: number | null;
  tasks: { stage: string; title: string }[];
}

export interface BackupPayload {
  app: "learnflow";
  version: 1;
  exportedAt: string;
  data: {
    projects: Project[];
    tasks: Task[];
    progressLogs: ProgressLog[];
    focusSessions: FocusSession[];
  };
}
