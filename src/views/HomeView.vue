<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import {
  CheckSquare,
  Flame,
  Plus,
  Sparkles,
  Timer,
  TrendingUp,
} from "@lucide/vue";
import AiImportModal from "../components/AiImportModal.vue";
import ProjectFormModal from "../components/ProjectFormModal.vue";
import { addProgressLog, loadAllData } from "../db";
import {
  computeMetricValue,
  computeProgressPercent,
  computeTodayStats,
  formatDuration,
  formatNumber,
  formatRelativeTime,
  getCategoryPreset,
} from "../domain";
import { CATEGORY_ICONS } from "../icons";
import type { FocusSession, ProgressLog, Project, Task } from "../types";

const router = useRouter();
const projects = shallowRef<Project[]>([]);
const tasks = shallowRef<Task[]>([]);
const progressLogs = shallowRef<ProgressLog[]>([]);
const focusSessions = shallowRef<FocusSession[]>([]);
const loaded = ref(false);

const showCreate = ref(false);
const showAiImport = ref(false);
const quickLogProjectId = ref<string | null>(null);
const quickLogValue = ref<string | number>("");
const quickNotice = ref("");

async function refresh() {
  const data = await loadAllData();
  projects.value = data.projects;
  tasks.value = data.tasks;
  progressLogs.value = data.progressLogs;
  focusSessions.value = data.focusSessions;
  loaded.value = true;
}

onMounted(refresh);

const todayLabel = computed(() =>
  new Date().toLocaleDateString("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }),
);

const stats = computed(() =>
  computeTodayStats(focusSessions.value, tasks.value),
);

const projectMap = computed(
  () => new Map(projects.value.map((p) => [p.id, p])),
);

const activeProjects = computed(() =>
  projects.value
    .filter((p) => p.status === "ACTIVE")
    .slice(0, 3)
    .map((project) => {
      const pLogs = progressLogs.value.filter(
        (l) => l.projectId === project.id,
      );
      const pTasks = tasks.value.filter((t) => t.projectId === project.id);
      const pSessions = focusSessions.value.filter(
        (s) => s.projectId === project.id,
      );
      const current = computeMetricValue(project.metricMode, pLogs);
      const percent = computeProgressPercent(current, project.metricTarget);
      const focusSec = pSessions.reduce((acc, s) => acc + s.durationSeconds, 0);
      return {
        project,
        current,
        percent,
        doneTasks: pTasks.filter((t) => t.done).length,
        totalTasks: pTasks.length,
        focusSec,
      };
    }),
);

const recentActivity = computed(() => {
  const items: {
    id: string;
    kind: "log" | "focus";
    title: string;
    detail: string;
    at: number;
    projectId: string | null;
  }[] = [];

  for (const log of progressLogs.value.slice(0, 12)) {
    const project = projectMap.value.get(log.projectId);
    const valPart =
      log.value !== null && project
        ? `${project.metricMode === "SUM" ? "+" : ""}${formatNumber(log.value)} ${project.metricUnit}`
        : "";
    const detail =
      [valPart, log.note].filter(Boolean).join(" · ") || "记录学习";
    items.push({
      id: `log-${log.id}`,
      kind: "log",
      title: project ? project.title : "学习记录",
      detail,
      at: log.createdAt,
      projectId: log.projectId,
    });
  }

  for (const s of focusSessions.value.slice(0, 12)) {
    const project = s.projectId ? projectMap.value.get(s.projectId) : null;
    items.push({
      id: `focus-${s.id}`,
      kind: "focus",
      title: project ? project.title : "自由专注",
      detail: `专注 ${formatDuration(s.durationSeconds)}${s.mode === "POMODORO" && s.completed ? " · 完整番茄" : ""}`,
      at: s.endedAt,
      projectId: s.projectId,
    });
  }

  return items.sort((a, b) => b.at - a.at).slice(0, 8);
});

function openQuickLog(projectId: string) {
  quickLogProjectId.value =
    quickLogProjectId.value === projectId ? null : projectId;
  quickLogValue.value = "";
  quickNotice.value = "";
}

async function submitQuickLog(project: Project) {
  const raw = String(quickLogValue.value ?? "").trim();
  const num = Number(raw);
  if (!raw || !Number.isFinite(num)) return;
  await addProgressLog(project.id, num, "");
  quickLogProjectId.value = null;
  quickLogValue.value = "";
  quickNotice.value = `已为「${project.title}」记录 ${project.metricMode === "SUM" ? "+" : ""}${formatNumber(num)} ${project.metricUnit}`;
  await refresh();
}

function handleProjectSaved(created: Project | null) {
  showCreate.value = false;
  if (created) {
    router.push(`/projects/${created.id}`);
  } else {
    refresh();
  }
}

function handleAiImported(project: Project) {
  showAiImport.value = false;
  router.push(`/projects/${project.id}`);
}
</script>

<template>
  <section aria-labelledby="home-title">
    <header class="page-head">
      <div>
        <h1 id="home-title">今日学习</h1>
        <p>{{ todayLabel }} · 数据仅保存于本机浏览器</p>
      </div>
      <div class="header-actions">
        <RouterLink to="/focus" class="primary">
          <Timer :size="17" aria-hidden="true" />开始专注
        </RouterLink>
        <button class="secondary" @click="showAiImport = true">
          <Sparkles :size="17" aria-hidden="true" />导入 AI 计划
        </button>
        <button class="secondary" @click="showCreate = true">
          <Plus :size="17" aria-hidden="true" />新建项目
        </button>
      </div>
    </header>

    <p v-if="quickNotice" role="status" class="notice">{{ quickNotice }}</p>

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-label">
          <Timer :size="15" aria-hidden="true" />今日专注
        </span>
        <strong class="stat-value">
          {{ formatDuration(stats.focusSecondsToday) }}
        </strong>
        <span class="stat-sub">休息时间不计入</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">
          <CheckSquare :size="15" aria-hidden="true" />今日完成任务
        </span>
        <strong class="stat-value">{{ stats.tasksDoneToday }} 项</strong>
        <span class="stat-sub">一键勾选即时统计</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">
          <TrendingUp :size="15" aria-hidden="true" />完整番茄
        </span>
        <strong class="stat-value"
          >{{ stats.completedPomodorosToday }} 个</strong
        >
        <span class="stat-sub">达到设定专注时长</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">
          <Flame :size="15" aria-hidden="true" />连续学习
        </span>
        <strong class="stat-value">{{ stats.streakDays }} 天</strong>
        <span class="stat-sub">有专注记录的连续天数</span>
      </div>
    </div>

    <div v-if="loaded && projects.length === 0" class="panel onboarding-card">
      <Sparkles :size="36" aria-hidden="true" />
      <h2>10 秒开启你的第一个学习项目</h2>
      <p>
        直接复制提示词给 ChatGPT / DeepSeek 生成学习计划 JSON
        一键导入，或者手动创建阅读、课程、刷题项目。进度、时长、掌握度各自独立显示。
      </p>
      <div class="onboarding-actions">
        <button class="primary" @click="showAiImport = true">
          <Sparkles :size="17" aria-hidden="true" />✨ 试用 AI
          计划导入（含示例）
        </button>
        <button class="secondary" @click="showCreate = true">
          <Plus :size="17" aria-hidden="true" />创建第一个项目
        </button>
      </div>
    </div>

    <template v-else-if="loaded">
      <section class="section-block">
        <div class="section-head">
          <h2>进行中的项目</h2>
          <RouterLink to="/projects">查看全部</RouterLink>
        </div>

        <p v-if="activeProjects.length === 0" class="muted">
          当前没有进行中的项目，去项目页新建或恢复一个吧。
        </p>

        <div v-else class="projects cards">
          <article
            v-for="item in activeProjects"
            :key="item.project.id"
            class="project-card"
          >
            <div class="project-meta">
              <span class="project-type">
                <component
                  :is="CATEGORY_ICONS[item.project.category]"
                  :size="16"
                  aria-hidden="true"
                />
                {{ getCategoryPreset(item.project.category).name }}
              </span>
              <span v-if="item.project.mastery !== null" class="badge">
                掌握 {{ item.project.mastery }}/5
              </span>
            </div>

            <h2>
              <RouterLink :to="`/projects/${item.project.id}`">
                {{ item.project.title }}
              </RouterLink>
            </h2>

            <div v-if="item.percent !== null" class="progress-track">
              <div
                class="progress-fill"
                :style="{ width: `${item.percent}%` }"
              />
            </div>

            <div class="progress-meta">
              <span>
                {{ item.project.metricName }}：
                <strong>
                  {{
                    item.current !== null
                      ? formatNumber(item.current)
                      : "未记录"
                  }}
                </strong>
                <template v-if="item.project.metricTarget">
                  / {{ formatNumber(item.project.metricTarget) }}
                </template>
                {{ item.project.metricUnit }}
                <template v-if="item.percent !== null">
                  （{{ item.percent }}%）
                </template>
              </span>
            </div>

            <small>
              任务 {{ item.doneTasks }}/{{ item.totalTasks }} · 专注
              {{ formatDuration(item.focusSec) }}
            </small>

            <form
              v-if="quickLogProjectId === item.project.id"
              class="inline-log-box"
              @submit.prevent="submitQuickLog(item.project)"
            >
              <input
                v-model="quickLogValue"
                type="number"
                step="any"
                :placeholder="
                  item.project.metricMode === 'SUM'
                    ? `新增${item.project.metricUnit}`
                    : `最新${item.project.metricUnit}`
                "
                required
                autofocus
              />
              <button type="submit" class="primary">保存</button>
            </form>

            <div class="card-foot-actions">
              <button class="secondary" @click="openQuickLog(item.project.id)">
                {{ item.project.metricMode === "SUM" ? "+ 记进度" : "记数值" }}
              </button>
              <RouterLink
                :to="{
                  path: '/focus',
                  query: { projectId: item.project.id },
                }"
                class="secondary"
              >
                专注
              </RouterLink>
            </div>
          </article>
        </div>
      </section>

      <section class="section-block">
        <div class="section-head">
          <h2>最近动态</h2>
        </div>
        <p v-if="recentActivity.length === 0" class="muted">
          今天还没有学习记录，点上方「开始专注」或「+ 记进度」留下第一条足迹。
        </p>
        <ul v-else class="activity-list">
          <li
            v-for="entry in recentActivity"
            :key="entry.id"
            class="activity-item"
          >
            <div class="activity-main">
              <strong>
                <RouterLink
                  v-if="entry.projectId && projectMap.has(entry.projectId)"
                  :to="`/projects/${entry.projectId}`"
                >
                  {{ entry.title }}
                </RouterLink>
                <template v-else>{{ entry.title }}</template>
              </strong>
              <span class="muted">{{ entry.detail }}</span>
            </div>
            <span class="activity-time">{{
              formatRelativeTime(entry.at)
            }}</span>
          </li>
        </ul>
      </section>
    </template>

    <ProjectFormModal
      v-if="showCreate"
      @close="showCreate = false"
      @saved="handleProjectSaved"
    />
    <AiImportModal
      v-if="showAiImport"
      @close="showAiImport = false"
      @imported="handleAiImported"
    />
  </section>
</template>
