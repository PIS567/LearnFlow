<script setup lang="ts">
import { computed, nextTick, onActivated, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import {
  Plus,
  SlidersHorizontal,
  LayoutGrid,
  List,
  FolderOpen,
  Search,
} from "@lucide/vue";
import type {
  LearningProject,
  LearningCategory,
} from "@learnflow/shared-types";
import { openWorkspace } from "./workspace";
import {
  filterProjects,
  statusLabels,
  projectMessage,
  type Workspace,
  type Filters,
} from "./project-view";
import { icons } from "./icons";
import GlassModal from "./GlassModal.vue";
import ProjectForm from "./ProjectForm.vue";
import ProjectFilters from "./ProjectFilters.vue";
const router = useRouter(),
  ws = shallowRef<Workspace>(),
  rows = shallowRef<LearningProject[]>([]),
  categories = shallowRef<LearningCategory[]>([]);
import ProgressMeter from "./ProgressMeter.vue";
const summaries =
  shallowRef<Awaited<ReturnType<Workspace["overview"]["library"]>>>();
const ready = ref(false),
  loadError = ref(false),
  busy = ref(false),
  error = ref(""),
  notice = ref("");
let generation = 0;
async function load() {
  const ticket = ++generation;
  loadError.value = false;
  try {
    const workspace = ws.value ?? (await openWorkspace());
    const [projects, cats, info] = await Promise.all([
      workspace.projects.list("all"),
      workspace.categories.list(),
      workspace.overview.library(),
    ]);
    if (ticket !== generation) return;
    ws.value = workspace;
    rows.value = projects;
    summaries.value = info;
    categories.value = cats;
    ready.value = true;
  } catch {
    if (ticket === generation) loadError.value = true;
  }
}
onActivated(load);
const query = ref(""),
  filters = ref<Filters>({ categories: [], statuses: [] }),
  sort = ref("recent"),
  view = ref("cards");
const filterCount = computed(
  () => filters.value.categories.length + filters.value.statuses.length,
);
const ordered = computed(() => {
  const list = filterProjects(rows.value, query.value, filters.value);
  return sort.value === "title"
    ? list.sort(
        (a, b) =>
          a.title.localeCompare(b.title, "zh-CN") || a.id.localeCompare(b.id),
      )
    : list.sort(
        (a, b) =>
          (summaries.value?.get(b.id)?.last ?? "").localeCompare(
            summaries.value?.get(a.id)?.last ?? "",
          ) ||
          b.createdAt.localeCompare(a.createdAt) ||
          a.id.localeCompare(b.id),
      );
});
const byId = computed(() => new Map(categories.value.map((c) => [c.id, c])));
const filterText = computed(() =>
  [
    ...filters.value.categories.map((id) => byId.value.get(id)?.name),
    ...filters.value.statuses.map((s) => statusLabels[s]),
  ].join("、"),
);
function clear() {
  query.value = "";
  filters.value = { categories: [], statuses: [] };
}
const modal = ref<"form" | "filters" | "delete" | "restore">(),
  selected = shallowRef<LearningProject>(),
  legacy = ref<"ACTIVE" | "DRAFT" | "PAUSED" | "COMPLETED">("ACTIVE");
const heading = ref<HTMLHeadingElement>();
function open(kind: typeof modal.value, p?: LearningProject) {
  selected.value = p;
  error.value = "";
  notice.value = "";
  modal.value = kind;
}
function close() {
  modal.value = undefined;
  error.value = "";
}
function addCategory(category: LearningCategory) {
  categories.value = [...categories.value, category];
}
function replace(project: LearningProject) {
  generation++;
  rows.value = [project, ...rows.value.filter((p) => p.id !== project.id)];
}
async function saved(project: LearningProject) {
  const created = !selected.value;
  replace(project);
  close();
  if (created) {
    await router.push({
      name: "project",
      params: { id: project.id },
      state: { createdProject: project.id },
    });
  } else {
    notice.value = "项目已保存到本机。";
    await focusList();
  }
}
async function focusList() {
  await nextTick();
  heading.value?.focus({ preventScroll: true });
}
async function change(
  action: "archive" | "restore" | "delete",
  p: LearningProject,
) {
  if (busy.value || !ws.value) return;
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    const service = ws.value.projects;
    if (action === "delete") {
      await service.remove(p.id, p.version, true);
      generation++;
      rows.value = rows.value.filter((row) => row.id !== p.id);
    } else {
      const updated =
        action === "archive"
          ? await service.archive(p.id, p.version)
          : await service.restore(
              p.id,
              p.version,
              modal.value === "restore" ? legacy.value : undefined,
            );
      replace(updated);
    }
    close();
    notice.value =
      action === "delete"
        ? "项目已删除。"
        : action === "archive"
          ? "项目已归档。"
          : "项目已恢复。";
    await focusList();
  } catch (err) {
    if (err instanceof Error && err.message === "restore-status-required") {
      open("restore", p);
    } else {
      error.value = projectMessage(err);
      if (err instanceof Error && err.message === "conflict") await load();
    }
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section aria-labelledby="projects-title">
    <header class="page-head">
      <div>
        <h1 ref="heading" id="projects-title" tabindex="-1">学习项目</h1>
        <p v-if="ready">{{ ordered.length }} 个项目</p>
      </div>
      <div class="actions">
        <RouterLink class="action-link" to="/route-import"
          >导入学习路线</RouterLink
        >
        <button
          class="primary"
          :disabled="!ready || loadError"
          @click="open('form')"
        >
          <Plus aria-hidden="true" :size="18" />新建项目
        </button>
      </div>
    </header>
    <p v-if="loadError" role="alert" class="error">
      项目读取失败。<button class="secondary" @click="load">重试</button>
    </p>
    <p v-else-if="!ready" role="status">正在打开私人空间…</p>
    <template v-else>
      <div class="project-toolbar">
        <label class="search-control"
          ><Search :size="18" aria-hidden="true" /><input
            type="search"
            aria-label="搜索项目名称"
            placeholder="搜索项目名称"
            v-model="query"
        /></label>
        <button class="secondary" @click="open('filters')">
          <SlidersHorizontal aria-hidden="true" :size="16" />筛选{{
            filterCount ? " · " + filterCount : ""
          }}
        </button>
        <select v-model="sort" aria-label="排序">
          <option value="recent">最近学习</option>
          <option value="title">项目名称</option>
        </select>
        <div class="view-switch" role="group" aria-label="视图">
          <button
            aria-label="卡片视图"
            :aria-pressed="view === 'cards'"
            @click="view = 'cards'"
          >
            <LayoutGrid :size="18" /></button
          ><button
            aria-label="列表视图"
            :aria-pressed="view === 'list'"
            @click="view = 'list'"
          >
            <List :size="18" />
          </button>
        </div>
      </div>
      <p v-if="filterText">
        当前筛选：{{ filterText }}
        <button class="text-button" @click="clear">清除条件</button>
      </p>
      <p v-if="notice" role="status" class="notice">{{ notice }}</p>
      <p v-if="error && !modal" role="alert" class="error">{{ error }}</p>
      <div v-if="!ordered.length" class="panel empty">
        <FolderOpen :size="32" aria-hidden="true" />
        <template v-if="!rows.length && !query.trim() && !filterCount"
          ><h2>还没有学习项目</h2>
          <button class="secondary" @click="open('form')">
            创建第一个项目
          </button></template
        >
        <template v-else
          ><h2>没有符合条件的项目</h2>
          <button
            v-if="filterCount || query.trim()"
            class="secondary"
            @click="clear"
          >
            清除筛选</button
          ><button
            v-else
            class="secondary"
            @click="filters = { categories: [], statuses: ['ARCHIVED'] }"
          >
            查看已归档项目
          </button></template
        >
      </div>
      <div v-else class="projects" :class="view">
        <article v-for="p in ordered" :key="p.id" class="project-card">
          <div class="project-meta">
            <span class="project-type"
              ><component
                v-if="byId.get(p.categoryId)"
                :is="icons[byId.get(p.categoryId)!.icon][0]"
                :size="17"
                aria-hidden="true"
              />{{ byId.get(p.categoryId)?.name ?? "原学习类别" }}</span
            ><span>{{ statusLabels[p.status] }}</span>
          </div>
          <h2>
            <RouterLink :to="{ name: 'project', params: { id: p.id } }">{{
              p.title
            }}</RouterLink>
          </h2>
          <p v-if="p.goal">{{ p.goal }}</p>
          <ProgressMeter
            v-if="summaries?.get(p.id)?.main"
            :item="summaries.get(p.id)!.main!"
          /><small v-else>主指标未设置</small>
          <small>{{ summaries?.get(p.id)?.last || "暂无学习记录" }}</small>
          <details class="actions">
            <summary :aria-label="p.title + '的更多操作'">更多操作</summary>
            <div>
              <button
                v-if="p.status !== 'ARCHIVED'"
                class="secondary"
                @click="open('form', p)"
              >
                编辑
              </button>
              <button
                v-if="p.status === 'ARCHIVED'"
                class="secondary"
                :disabled="busy"
                @click="change('restore', p)"
              >
                恢复
              </button>
              <button
                v-else
                class="secondary"
                :disabled="busy"
                @click="change('archive', p)"
              >
                归档
              </button>
              <button class="secondary danger" @click="open('delete', p)">
                删除
              </button>
            </div>
          </details>
        </article>
      </div>
    </template>
    <ProjectForm
      v-if="modal === 'form' && ws"
      :workspace="ws"
      :categories="categories"
      :project="selected"
      @close="close"
      @saved="saved"
      @category="addCategory"
      @conflict="load"
    />
    <ProjectFilters
      v-if="modal === 'filters'"
      :filters="filters"
      :rows="rows"
      :query="query"
      :categories="categories"
      @close="close"
      @apply="
        filters = $event;
        close();
      "
    />
    <GlassModal
      v-if="modal === 'delete' && selected"
      title="删除项目"
      :busy="busy"
      @close="close"
      ><p>
        确认删除「{{
          selected.title
        }}」？项目及其任务、指标和关联学习记录将从日常视图中隐藏。
      </p>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <footer class="dialog-actions">
        <button class="secondary" autofocus :disabled="busy" @click="close">
          取消</button
        ><button
          class="primary destructive"
          :disabled="busy"
          @click="change('delete', selected)"
        >
          确认删除
        </button>
      </footer></GlassModal
    >
    <GlassModal
      v-if="modal === 'restore' && selected"
      title="恢复项目"
      :busy="busy"
      @close="close"
      ><label for="restore-status">旧项目缺少归档前的状态，请选择恢复状态</label
      ><select id="restore-status" v-model="legacy">
        <template v-for="(label, s) in statusLabels" :key="s"
          ><option v-if="s !== 'ARCHIVED'" :value="s">
            {{ label }}
          </option></template
        >
      </select>
      <p v-if="error" role="alert">{{ error }}</p>
      <button
        class="primary"
        :disabled="busy"
        @click="change('restore', selected)"
      >
        确认恢复
      </button></GlassModal
    >
  </section>
</template>
