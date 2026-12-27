<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import {
  FolderOpen,
  LayoutGrid,
  List,
  Plus,
  Search,
  Sparkles,
} from "@lucide/vue";
import AiImportModal from "../components/AiImportModal.vue";
import ProjectFormModal from "../components/ProjectFormModal.vue";
import { deleteProject, loadAllData, updateProject } from "../db";
import {
  CATEGORIES,
  computeMetricValue,
  computeProgressPercent,
  formatDuration,
  formatNumber,
  getCategoryPreset,
  STATUS_LABELS,
} from "../domain";
import { CATEGORY_ICONS } from "../icons";
import type {
  CategoryId,
  FocusSession,
  ProgressLog,
  Project,
  ProjectStatus,
  Task,
} from "../types";

const router = useRouter();
const projects = shallowRef<Project[]>([]);
const tasks = shallowRef<Task[]>([]);
const progressLogs = shallowRef<ProgressLog[]>([]);
const focusSessions = shallowRef<FocusSession[]>([]);
const loaded = ref(false);

const query = ref("");
const categoryFilter = ref<CategoryId | "all">("all");
const statusFilter = ref<ProjectStatus | "all">("ACTIVE");
const viewMode = ref<"cards" | "list">("cards");

const showCreate = ref(false);
const showAiImport = ref(false);
const editingProject = shallowRef<Project | undefined>(undefined);
const notice = ref("");

async function refresh() {
  const data = await loadAllData();
  projects.value = data.projects;
  tasks.value = data.tasks;
  progressLogs.value = data.progressLogs;
  focusSessions.value = data.focusSessions;
  loaded.value = true;
}

onMounted(refresh);

const enriched = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return projects.value
    .filter((p) => {
      if (statusFilter.value !== "all" && p.status !== statusFilter.value) {
        return false;
      }
      if (
        categoryFilter.value !== "all" &&
        p.category !== categoryFilter.value
      ) {
        return false;
      }
      if (needle && !p.title.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    })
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
    });
});

function openCreate() {
  editingProject.value = undefined;
  showCreate.value = true;
}

function openEdit(project: Project) {
  editingProject.value = project;
  showCreate.value = true;
}

async function handleSaved(created: Project | null) {
  showCreate.value = false;
  if (created) {
    await router.push(`/projects/${created.id}`);
  } else {
    notice.value = "项目已更新。";
    await refresh();
  }
}

function handleAiImported(project: Project) {
  showAiImport.value = false;
  router.push(`/projects/${project.id}`);
}

async function setStatus(project: Project, next: ProjectStatus) {
  await updateProject(project.id, { status: next });
  notice.value = `已将「${project.title}」设为${STATUS_LABELS[next]}。`;
  await refresh();
}

async function handleDelete(project: Project) {
  if (
    !window.confirm(
      `确认删除项目「${project.title}」及其任务和进度记录？累计专注时长会被保留。`,
    )
  ) {
    return;
  }
  await deleteProject(project.id);
  notice.value = `已删除「${project.title}」。`;
  await refresh();
}
</script>

<template>
  <section aria-labelledby="projects-title">
    <header class="page-head">
      <div>
        <h1 id="projects-title">学习项目</h1>
        <p v-if="loaded">共 {{ enriched.length }} 个匹配项目</p>
      </div>
      <div class="header-actions">
        <button class="secondary" @click="showAiImport = true">
          <Sparkles :size="17" aria-hidden="true" />导入 AI 计划
        </button>
        <button class="primary" @click="openCreate">
          <Plus :size="17" aria-hidden="true" />新建项目
        </button>
      </div>
    </header>

    <div class="status-tabs" role="tablist" aria-label="按状态筛选">
      <button
        v-for="tab in ['ACTIVE', 'COMPLETED', 'ARCHIVED', 'all'] as const"
        :key="tab"
        role="tab"
        :aria-selected="statusFilter === tab"
        :class="{ active: statusFilter === tab }"
        @click="statusFilter = tab"
      >
        {{ tab === "all" ? "全部" : STATUS_LABELS[tab] }}
      </button>
    </div>

    <div class="project-toolbar">
      <label class="search-control">
        <Search :size="18" aria-hidden="true" />
        <input
          v-model="query"
          type="search"
          aria-label="搜索项目名称"
          placeholder="搜索项目名称"
        />
      </label>

      <select v-model="categoryFilter" aria-label="按类别筛选">
        <option value="all">全部类别</option>
        <option v-for="c in CATEGORIES" :key="c.id" :value="c.id">
          {{ c.name }}
        </option>
      </select>

      <div class="view-switch" role="group" aria-label="切换视图">
        <button
          aria-label="卡片视图"
          :aria-pressed="viewMode === 'cards'"
          @click="viewMode = 'cards'"
        >
          <LayoutGrid :size="18" />
        </button>
        <button
          aria-label="列表视图"
          :aria-pressed="viewMode === 'list'"
          @click="viewMode = 'list'"
        >
          <List :size="18" />
        </button>
      </div>
    </div>

    <p v-if="notice" role="status" class="notice">{{ notice }}</p>

    <div v-if="loaded && enriched.length === 0" class="panel empty">
      <FolderOpen :size="32" aria-hidden="true" />
      <h2>没有找到学习项目</h2>
      <div class="onboarding-actions">
        <button class="primary" @click="openCreate">新建项目</button>
        <button class="secondary" @click="showAiImport = true">
          导入 AI 计划
        </button>
      </div>
    </div>

    <div v-else-if="loaded" class="projects" :class="viewMode">
      <article
        v-for="item in enriched"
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
          <span>{{ STATUS_LABELS[item.project.status] }}</span>
        </div>

        <h2>
          <RouterLink :to="`/projects/${item.project.id}`">
            {{ item.project.title }}
          </RouterLink>
        </h2>

        <p v-if="item.project.goal" class="muted">{{ item.project.goal }}</p>

        <div v-if="item.percent !== null" class="progress-track">
          <div class="progress-fill" :style="{ width: `${item.percent}%` }" />
        </div>
        <div class="progress-meta">
          <span>
            {{ item.project.metricName }}：
            {{ item.current !== null ? formatNumber(item.current) : "未记录" }}
            <template v-if="item.project.metricTarget">
              / {{ formatNumber(item.project.metricTarget) }}
            </template>
            {{ item.project.metricUnit }}
            <template v-if="item.percent !== null">
              · {{ item.percent }}%
            </template>
          </span>
        </div>

        <small>
          任务 {{ item.doneTasks }}/{{ item.totalTasks }} · 专注
          {{ formatDuration(item.focusSec) }}
          <template v-if="item.project.mastery !== null">
            · 掌握度 {{ item.project.mastery }}/5
          </template>
        </small>

        <details class="actions">
          <summary>更多操作</summary>
          <div>
            <button class="secondary" @click="openEdit(item.project)">
              编辑
            </button>
            <button
              v-if="item.project.status !== 'ARCHIVED'"
              class="secondary"
              @click="setStatus(item.project, 'ARCHIVED')"
            >
              归档
            </button>
            <button
              v-else
              class="secondary"
              @click="setStatus(item.project, 'ACTIVE')"
            >
              恢复
            </button>
            <button
              class="secondary danger"
              @click="handleDelete(item.project)"
            >
              删除
            </button>
          </div>
        </details>
      </article>
    </div>

    <ProjectFormModal
      v-if="showCreate"
      :project="editingProject"
      @close="showCreate = false"
      @saved="handleSaved"
    />
    <AiImportModal
      v-if="showAiImport"
      @close="showAiImport = false"
      @imported="handleAiImported"
    />
  </section>
</template>
