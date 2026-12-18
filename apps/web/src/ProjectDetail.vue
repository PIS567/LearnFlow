<script setup lang="ts">
import Timeline from "./Timeline.vue";
const revision = ref(0);
import ProgressMeter from "./ProgressMeter.vue";
import RecordDialog from "./RecordDialog.vue";
import MetricSettings from "./MetricSettings.vue";
import { computed, nextTick } from "vue";
import { useRoute } from "vue-router";
import { duration, problem } from "./record-utils";
import type {
  ProgressService,
  LearningService,
  TaskRow,
} from "@learnflow/core";
import TaskTree from "./TaskTree.vue";
import { ref, shallowRef, watch } from "vue";
import type {
  LearningProject,
  LearningCategory,
} from "@learnflow/shared-types";
import { entityIdSchema } from "@learnflow/schemas";
import { openWorkspace } from "./workspace";
import { statusLabels } from "./project-view";
import { useRouter } from "vue-router";
const router = useRouter();
const props = defineProps<{ id: string }>();
const created = ref(false);
const project = shallowRef<LearningProject>(),
  category = shallowRef<LearningCategory>();
const route = useRoute();
const tabs = {
  overview: "概览",
  route: "学习路线",
  records: "学习记录",
  analysis: "数据分析",
  settings: "项目设置",
};
const tab = computed(() =>
  Object.hasOwn(tabs, String(route.query.page))
    ? String(route.query.page)
    : "overview",
);
watch(
  tab,
  async () => {
    await nextTick();
    document
      .querySelector(".tabs [aria-current=page]")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  },
  { immediate: true },
);
const stats = shallowRef<Awaited<ReturnType<ProgressService["read"]>>>(),
  entries = shallowRef<Awaited<ReturnType<LearningService["list"]>>>([]),
  rows = shallowRef<TaskRow[]>([]);
const current = computed(
  () =>
    rows.value.find((t) => t.id === route.query.task) ??
    rows.value.find((t) => t.status === "IN_PROGRESS") ??
    rows.value.find((t) => t.id === entries.value[0]?.allocations[0]?.taskId),
);
const dialog = ref(""),
  feedback = ref(""),
  issue = ref("");
async function refresh(saved = false) {
  dialog.value = "";
  issue.value = "";
  if (saved) feedback.value = "已保存到本机";
  const id = project.value?.id;
  if (!id) return;
  try {
    const ws = await openWorkspace();
    const [s, list, tree] = await Promise.all([
      ws.progress.read(id),
      ws.learning.list(id),
      ws.tasks.read(id),
    ]);
    if (id === project.value?.id) {
      stats.value = s;
      entries.value = list;
      revision.value++;
      rows.value = tree.rows;
    }
  } catch (e) {
    issue.value = problem(e);
  }
}
const state = ref("loading");
let sequence = 0;
async function load() {
  const request = ++sequence;
  stats.value = undefined;
  feedback.value = "";
  dialog.value = "";
  created.value = history.state?.createdProject === props.id;
  if (created.value)
    history.replaceState({ ...history.state, createdProject: null }, "");
  state.value = "loading";
  try {
    const id = entityIdSchema.safeParse(props.id);
    const ws = await openWorkspace();
    const record = id.success ? await ws.projects.get(id.data) : undefined;
    const cats = record ? await ws.categories.list() : [];
    if (request !== sequence) return;
    project.value = record;
    category.value = cats.find((c) => c.id === record?.categoryId);
    state.value = record ? "ready" : "missing";
    await refresh();
  } catch {
    if (request === sequence) state.value = "error";
  }
}
watch(() => props.id, load, { immediate: true });
</script>
<template>
  <button
    class="text-button"
    @click="
      router.options.history.state.back === '/projects'
        ? router.back()
        : router.push('/projects')
    "
  >
    返回项目
  </button>
  <section class="section-panel">
    <p v-if="state === 'loading'" role="status">正在读取项目…</p>
    <p v-else-if="state === 'error'" role="alert">
      读取失败。<button class="secondary" @click="load">重试</button>
    </p>
    <h1 v-else-if="state === 'missing'">项目已移除或不存在</h1>
    <template v-else-if="project"
      ><h1>{{ project.title }}</h1>
      <p v-if="created" class="notice" role="status">
        项目已建好，已保存到本机。
      </p>
      <div class="line spread">
        <span class="pill"
          >{{ statusLabels[project.status] }} · {{ category?.name }}</span
        >
        <div v-if="project.status !== 'ARCHIVED'" class="line">
          <button class="secondary" @click="dialog = 'quick'">快速记录</button
          ><button
            v-if="stats?.items.some((m) => m.inputMode === 'MANUAL')"
            class="secondary"
            @click="dialog = 'progress'"
          >
            记进度</button
          ><RouterLink
            class="action-link"
            :to="{ path: '/focus', query: { project: project.id } }"
            >开始专注</RouterLink
          >
        </div>
      </div>
      <nav class="tabs" aria-label="项目分页">
        <RouterLink
          v-for="(name, k) in tabs"
          :key="k"
          :to="{ query: { page: k } }"
          :aria-current="tab === k ? 'page' : 'false'"
          >{{ name }}</RouterLink
        >
      </nav>
      <p v-if="issue" role="alert">
        {{ issue }}<button class="secondary" @click="refresh()">重试</button>
      </p>
      <p v-if="feedback" role="status">{{ feedback }}</p>
      <RecordDialog
        v-if="dialog"
        :title="project.title"
        :project-id="project.id"
        :task="current?.id"
        :full="dialog === 'full'"
        :progress-only="dialog === 'progress'"
        @close="dialog = ''"
        @saved="refresh(true)"
      />
      <div v-if="stats" class="flow">
        <section v-if="tab === 'overview'" class="duo">
          <div class="panel flow current-progress">
            <h2>主指标进度</h2>
            <ProgressMeter v-if="stats.main" :item="stats.main" /><RouterLink
              v-else
              :to="{ query: { page: 'settings' } }"
              >设置主指标</RouterLink
            >
            <p class="quiet">
              累计学习 {{ duration(stats.seconds) }} · 任务
              {{ stats.finished }} / {{ stats.taskCount }}
            </p>
            <RouterLink
              :to="{ query: { page: 'route', task: current?.id } }"
              class="action-link"
              >{{
                current
                  ? "当前位置 · " + current.title
                  : rows.length
                    ? "查看学习路线"
                    : "添加首个任务"
              }}
              →</RouterLink
            >
          </div>
          <div class="panel">
            <h2>项目信息</h2>
            <dl class="template-detail">
              <dt>学习类别</dt>
              <dd>{{ category?.name }}</dd>
              <dt>项目状态</dt>
              <dd>{{ statusLabels[project.status] }}</dd>
              <dt v-if="project.startDate">起始日期</dt>
              <dd v-if="project.startDate">{{ project.startDate }}</dd>
              <dt v-if="project.targetDate">目标日期</dt>
              <dd v-if="project.targetDate">{{ project.targetDate }}</dd>
              <dt v-if="project.tags.length">标签</dt>
              <dd v-if="project.tags.length">{{ project.tags.join("、") }}</dd>
              <dt>学习目标</dt>
              <dd>{{ project.goal || "未设置" }}</dd>
              <dt v-if="project.description">说明</dt>
              <dd>{{ project.description }}</dd>
            </dl>
            <RouterLink
              :to="{ path: '/reviews', query: { project: project.id } }"
              >撰写项目阶段复盘</RouterLink
            >
          </div>
        </section>
        <TaskTree
          :locate-id="
            typeof route.query.task === 'string' ? route.query.task : undefined
          "
          v-if="tab === 'route'"
          :key="project.id"
          :project-id="project.id"
          :current="current?.id"
          @changed="refresh()"
        />
        <template v-if="tab === 'settings'">
          <MetricSettings
            v-if="project.status !== 'ARCHIVED'"
            :project-id="project.id"
            :items="stats.items"
            :stamp="stats.stamp"
            :has-template="!!project.settings.template"
            @changed="refresh(true)"
          />
          <p>
            编辑项目信息、归档或删除请前往
            <RouterLink to="/projects">项目列表</RouterLink> 的更多操作。
          </p>
        </template>
        <section v-if="tab === 'analysis'" class="panel flow">
          <h2>项目数据</h2>
          <div class="duo">
            <div class="entry">
              <p class="quiet">累计学习</p>
              <h3>{{ duration(stats.seconds) }}</h3>
            </div>
            <div class="entry">
              <p class="quiet">最近一次自评</p>
              <h3>{{ stats.mastery ? stats.mastery + " / 5" : "未评价" }}</h3>
            </div>
          </div>
          <p>普通任务已完成 {{ stats.finished }} / {{ stats.taskCount }} 项</p>
          <p v-if="!stats.items.length">暂未配置指标</p>
          <ProgressMeter
            v-for="m in stats.summaries"
            :key="m.metric.id"
            :item="m"
          />
          <p class="quiet">各项指标单独统计。未填写自评时掌握程度为未评价。</p>
        </section>
        <section
          v-if="tab === 'records' || tab === 'overview'"
          class="panel flow"
        >
          <div class="line spread">
            <h2>{{ tab === "overview" ? "最近记录" : "学习记录" }}</h2>
            <button
              v-if="tab === 'records' && project.status !== 'ARCHIVED'"
              class="primary"
              @click="dialog = 'full'"
            >
              完整记录
            </button>
          </div>
          <Timeline
            @changed="refresh()"
            v-if="tab === 'records'"
            :revision="revision"
            :project-id="project.id"
            :read-only="project.status === 'ARCHIVED'"
          />
          <p
            v-if="tab === 'overview' && !entries.length && !stats.events.length"
          >
            还没有学习记录
          </p>
          <div
            v-for="a in entries.slice(0, tab === 'overview' ? 3 : 0)"
            :key="a.id"
            class="entry flow"
          >
            <small
              >{{ a.logDate }} · {{ duration(a.durationSeconds) }} ·
              {{ a.source === "TIMER" ? "专注" : "手填" }}</small
            ><strong>{{ a.content }}</strong>
            <p>{{ a.memo }}</p>
            <span v-for="part in a.allocations" :key="part.id"
              >{{
                rows.find((t) => t.id === part.taskId)?.title ?? "历史任务"
              }}
              · {{ duration(part.allocatedDurationSeconds) }}</span
            >
          </div>
          <div
            v-for="e in stats.events.slice(
              0,
              tab === 'overview' ? 3 : undefined,
            )"
            :key="e.id"
            class="entry line"
          >
            {{ new Date(e.occurredAt).toLocaleString() }} ·
            {{
              stats.items.find((m) => m.id === e.metricId)?.name ?? "历史指标"
            }}
            {{ e.operation === "ADD" ? "+" : "" }}{{ e.value }}
            {{ stats.items.find((m) => m.id === e.metricId)?.unit }}
          </div>
        </section>
      </div></template
    >
  </section>
</template>
