<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";
import { ArrowLeft, Pencil, Plus, Star, Timer, Trash2 } from "@lucide/vue";
import ProjectFormModal from "../components/ProjectFormModal.vue";
import {
  addProgressLog,
  addTask,
  db,
  deleteProgressLog,
  deleteProject,
  deleteTask,
  toggleTask,
  updateProject,
} from "../db";
import {
  computeMetricValue,
  computeProgressPercent,
  formatDuration,
  formatNumber,
  formatRelativeTime,
  getCategoryPreset,
  METRIC_MODE_LABELS,
  STATUS_LABELS,
} from "../domain";
import { CATEGORY_ICONS } from "../icons";
import type {
  FocusSession,
  ProgressLog,
  Project,
  ProjectStatus,
  Task,
} from "../types";

const props = defineProps<{ id: string }>();
const router = useRouter();

const project = shallowRef<Project | null>(null);
const tasks = shallowRef<Task[]>([]);
const logs = shallowRef<ProgressLog[]>([]);
const sessions = shallowRef<FocusSession[]>([]);
const state = ref<"loading" | "ready" | "missing">("loading");

const showEdit = ref(false);
const notice = ref("");

// Quick progress form
const metricInput = ref<string | number>("");
const metricNote = ref("");

// Task add form
const newTaskTitle = ref("");
const newTaskStage = ref("");

// Note form
const noteInput = ref("");

async function load() {
  state.value = "loading";
  const found = await db.projects.get(props.id);
  if (!found) {
    project.value = null;
    state.value = "missing";
    return;
  }
  const [pTasks, pLogs, pSessions] = await Promise.all([
    db.tasks.where("projectId").equals(found.id).sortBy("order"),
    db.progressLogs
      .where("projectId")
      .equals(found.id)
      .reverse()
      .sortBy("createdAt"),
    db.focusSessions.where("projectId").equals(found.id).toArray(),
  ]);
  project.value = found;
  tasks.value = pTasks;
  logs.value = pLogs.sort((a, b) => b.createdAt - a.createdAt);
  sessions.value = pSessions;
  state.value = "ready";
}

watch(() => props.id, load, { immediate: true });

const metricCurrent = computed(() =>
  project.value
    ? computeMetricValue(project.value.metricMode, logs.value)
    : null,
);

const metricPercent = computed(() =>
  project.value
    ? computeProgressPercent(metricCurrent.value, project.value.metricTarget)
    : null,
);

const totalFocusSeconds = computed(() =>
  sessions.value.reduce((acc, s) => acc + s.durationSeconds, 0),
);

const doneTaskCount = computed(() => tasks.value.filter((t) => t.done).length);

const groupedTasks = computed(() => {
  const map = new Map<string, Task[]>();
  for (const task of tasks.value) {
    const key = task.stage || "学习清单";
    const list = map.get(key) ?? [];
    list.push(task);
    map.set(key, list);
  }
  return Array.from(map.entries()).map(([stage, items]) => ({ stage, items }));
});

function flash(message: string) {
  notice.value = message;
  setTimeout(() => {
    if (notice.value === message) notice.value = "";
  }, 2500);
}

async function handleStatusChange(event: Event) {
  if (!project.value) return;
  const next = (event.target as HTMLSelectElement).value as ProjectStatus;
  await updateProject(project.value.id, { status: next });
  await load();
  flash(`状态已更新为${STATUS_LABELS[next]}`);
}

async function setMastery(level: number) {
  if (!project.value) return;
  const next = project.value.mastery === level ? null : level;
  await updateProject(project.value.id, { mastery: next });
  await load();
}

async function submitMetric() {
  if (!project.value) return;
  const raw = String(metricInput.value ?? "").trim();
  const num = Number(raw);
  if (!raw || !Number.isFinite(num)) return;
  await addProgressLog(project.value.id, num, metricNote.value);
  metricInput.value = "";
  metricNote.value = "";
  await load();
  flash("进度已记录");
}

async function submitNote() {
  if (!project.value) return;
  const text = noteInput.value.trim();
  if (!text) return;
  await addProgressLog(project.value.id, null, text);
  noteInput.value = "";
  await load();
  flash("笔记已保存");
}

async function handleAddTask() {
  if (!project.value) return;
  const title = newTaskTitle.value.trim();
  if (!title) return;
  await addTask(project.value.id, title, newTaskStage.value);
  newTaskTitle.value = "";
  await load();
}

async function handleToggleTask(task: Task) {
  await toggleTask(task);
  await load();
}

async function handleDeleteTask(task: Task) {
  await deleteTask(task);
  await load();
}

async function handleDeleteLog(logId: string) {
  await deleteProgressLog(logId);
  await load();
}

async function handleDeleteProject() {
  if (!project.value) return;
  if (
    !window.confirm(
      `确认删除「${project.value.title}」及其任务和进度记录？累计专注时长会被保留。`,
    )
  ) {
    return;
  }
  await deleteProject(project.value.id);
  router.push("/projects");
}
</script>

<template>
  <section>
    <RouterLink
      to="/projects"
      class="text-button"
      style="display: inline-flex; align-items: center; gap: 0.35rem"
    >
      <ArrowLeft :size="16" aria-hidden="true" />返回项目列表
    </RouterLink>

    <div v-if="state === 'loading'" class="panel section-panel">
      <p role="status">正在读取项目…</p>
    </div>

    <div v-else-if="state === 'missing'" class="panel section-panel">
      <h1>项目不存在或已删除</h1>
      <RouterLink to="/projects" class="primary">回到项目列表</RouterLink>
    </div>

    <template v-else-if="project">
      <header class="detail-head">
        <div>
          <div class="detail-meta-row">
            <span class="badge">
              <component
                :is="CATEGORY_ICONS[project.category]"
                :size="14"
                aria-hidden="true"
              />
              {{ getCategoryPreset(project.category).name }}
            </span>
            <select
              class="status-select"
              :value="project.status"
              aria-label="项目状态"
              @change="handleStatusChange"
            >
              <option
                v-for="(label, key) in STATUS_LABELS"
                :key="key"
                :value="key"
              >
                {{ label }}
              </option>
            </select>
          </div>
          <h1>{{ project.title }}</h1>
          <p v-if="project.goal">{{ project.goal }}</p>
        </div>

        <div class="header-actions">
          <RouterLink
            :to="{ path: '/focus', query: { projectId: project.id } }"
            class="primary"
          >
            <Timer :size="16" aria-hidden="true" />开始专注
          </RouterLink>
          <button class="secondary" @click="showEdit = true">
            <Pencil :size="16" aria-hidden="true" />编辑
          </button>
          <button class="secondary danger" @click="handleDeleteProject">
            <Trash2 :size="16" aria-hidden="true" />删除
          </button>
        </div>
      </header>

      <p v-if="notice" role="status" class="notice">{{ notice }}</p>

      <!-- Three independent metrics: Progress ≠ Time ≠ Mastery -->
      <div class="stat-grid stat-grid-3">
        <div class="stat-card">
          <span class="stat-label">
            {{ project.metricName }}（{{
              METRIC_MODE_LABELS[project.metricMode]
            }}）
          </span>
          <strong class="stat-value">
            {{
              metricCurrent !== null ? formatNumber(metricCurrent) : "未记录"
            }}
            <template v-if="project.metricTarget">
              <span class="muted" style="font-size: 1rem; font-weight: 500">
                / {{ formatNumber(project.metricTarget) }}
              </span>
            </template>
            <span class="muted" style="font-size: 0.95rem; font-weight: 500">
              {{ project.metricUnit }}
            </span>
          </strong>
          <div v-if="metricPercent !== null" class="progress-track">
            <div
              class="progress-fill"
              :style="{ width: `${metricPercent}%` }"
            />
          </div>
          <span v-if="metricPercent !== null" class="stat-sub">
            已完成 {{ metricPercent }}%
          </span>

          <form class="quick-record-form" @submit.prevent="submitMetric">
            <input
              v-model="metricInput"
              type="number"
              step="any"
              :placeholder="
                project.metricMode === 'SUM' ? '本次新增' : '当前数值'
              "
              aria-label="进度数值"
              required
            />
            <input
              v-model="metricNote"
              placeholder="备注（可选）"
              aria-label="进度备注"
            />
            <button type="submit" class="primary">记录</button>
          </form>
        </div>

        <div class="stat-card">
          <span class="stat-label">累计专注投入</span>
          <strong class="stat-value">
            {{ formatDuration(totalFocusSeconds) }}
          </strong>
          <span class="stat-sub">
            共 {{ sessions.length }} 次专注 · 独立于进度与掌握度
          </span>
          <div style="margin-top: auto; padding-top: 0.5rem">
            <RouterLink
              :to="{ path: '/focus', query: { projectId: project.id } }"
              class="secondary"
            >
              <Timer :size="15" aria-hidden="true" />专注此项目
            </RouterLink>
          </div>
        </div>

        <div class="stat-card">
          <span class="stat-label">掌握度自评</span>
          <strong class="stat-value">
            {{ project.mastery !== null ? `${project.mastery} / 5` : "未自评" }}
          </strong>
          <div
            class="mastery-stars"
            role="group"
            aria-label="选择掌握程度 1 到 5 分"
          >
            <button
              v-for="n in 5"
              :key="n"
              type="button"
              class="star-btn"
              :class="{
                active: project.mastery !== null && n <= project.mastery,
              }"
              :aria-label="`掌握度 ${n} 分`"
              :aria-pressed="project.mastery === n"
              @click="setMastery(n)"
            >
              <Star :size="16" aria-hidden="true" />
            </button>
          </div>
          <span class="stat-sub">独立自评，不随专注时长自动折算</span>
        </div>
      </div>

      <div class="detail-columns">
        <!-- Simple 1-click task checklist -->
        <section class="panel" style="padding: 1.35rem">
          <div class="section-head">
            <h2>学习任务（{{ doneTaskCount }}/{{ tasks.length }}）</h2>
          </div>

          <form class="task-add-bar" @submit.prevent="handleAddTask">
            <input
              v-model="newTaskTitle"
              placeholder="输入新任务，回车即可添加…"
              aria-label="新任务标题"
              required
            />
            <input
              v-model="newTaskStage"
              placeholder="阶段（可选）"
              aria-label="任务阶段"
            />
            <button type="submit" class="primary">
              <Plus :size="16" aria-hidden="true" />添加
            </button>
          </form>

          <p v-if="tasks.length === 0" class="muted">
            还没有任务。在上方输入一条开始吧，点击勾选即可完成。
          </p>

          <div
            v-for="group in groupedTasks"
            :key="group.stage"
            class="stage-group"
          >
            <h3 class="stage-title">{{ group.stage }}</h3>
            <ul class="task-list">
              <li v-for="task in group.items" :key="task.id" class="task-row">
                <label class="task-check-label">
                  <input
                    type="checkbox"
                    :checked="task.done"
                    @change="handleToggleTask(task)"
                  />
                  <span :class="{ 'task-done': task.done }">
                    {{ task.title }}
                  </span>
                </label>
                <div class="task-row-actions">
                  <RouterLink
                    :to="{
                      path: '/focus',
                      query: { projectId: project.id, taskId: task.id },
                    }"
                    class="task-icon-btn"
                    title="专注此任务"
                    aria-label="专注此任务"
                  >
                    <Timer :size="16" aria-hidden="true" />
                  </RouterLink>
                  <button
                    type="button"
                    class="task-icon-btn danger"
                    title="删除任务"
                    aria-label="删除任务"
                    @click="handleDeleteTask(task)"
                  >
                    <Trash2 :size="15" aria-hidden="true" />
                  </button>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <!-- Study notes & progress timeline -->
        <section class="panel" style="padding: 1.35rem">
          <div class="section-head">
            <h2>记录与笔记</h2>
          </div>

          <form class="note-form" @submit.prevent="submitNote">
            <input
              v-model="noteInput"
              placeholder="随手记一条心得、卡点或下一步…"
              aria-label="学习笔记"
              required
            />
            <button type="submit" class="secondary">保存笔记</button>
          </form>

          <p v-if="logs.length === 0" class="muted">暂无进度记录或笔记。</p>

          <ul v-else class="activity-list">
            <li v-for="log in logs" :key="log.id" class="activity-item">
              <div class="activity-main">
                <strong v-if="log.value !== null">
                  {{ project.metricMode === "SUM" ? "+" : ""
                  }}{{ formatNumber(log.value) }}
                  {{ project.metricUnit }}
                </strong>
                <span v-if="log.note" class="muted">{{ log.note }}</span>
                <span class="activity-time">
                  {{ formatRelativeTime(log.createdAt) }}
                </span>
              </div>
              <button
                type="button"
                class="task-icon-btn danger"
                aria-label="删除记录"
                @click="handleDeleteLog(log.id)"
              >
                <Trash2 :size="15" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </section>
      </div>

      <ProjectFormModal
        v-if="showEdit"
        :project="project"
        @close="showEdit = false"
        @saved="
          showEdit = false;
          load();
          flash('项目已更新');
        "
      />
    </template>
  </section>
</template>
