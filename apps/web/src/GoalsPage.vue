<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  goalInput,
  goalModes,
  goalPeriods,
  type Goal,
} from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import type { GoalService } from "@learnflow/core";
import GlassModal from "./GlassModal.vue";
import { newId, openWorkspace } from "./workspace";

const route = useRoute(),
  router = useRouter();
const data = shallowRef<Awaited<ReturnType<GoalService["read"]>>>();
const detail = computed(() =>
  data.value?.goals.find((g) => g.id === route.params.id),
);
const periods = { YEAR: "年度", QUARTER: "季度", MONTH: "月度" };
const modes = {
  MANUAL: "手动更新",
  METRIC: "指定指标",
  CHILDREN: "子目标汇总",
  PROJECTS: "项目指标汇总",
};
const statuses = { ACTIVE: "进行中", PAUSED: "已暂停", DONE: "已完成" };
const archive = ref(false),
  error = ref(""),
  busy = ref(false);
const edited = shallowRef<Goal>(),
  editId = shallowRef<EntityId>();
const removal = shallowRef<Goal>();
const projectId = shallowRef<EntityId>(),
  metricId = shallowRef<EntityId>();
const selectedLinks = computed(
  () => data.value?.links.filter((l) => l.goalId === detail.value?.id) ?? [],
);
const choices = computed(
  () =>
    data.value?.metrics.filter((m) =>
      selectedLinks.value.some((l) => l.projectId === m.projectId),
    ) ?? [],
);
function draftFor(goal?: Goal, parent?: Goal) {
  return {
    name: goal?.name ?? "",
    description: goal?.description ?? "",
    categoryId: goal?.categoryId ?? null,
    periodType:
      goal?.periodType ??
      (parent?.periodType === "YEAR" ? "QUARTER" : parent ? "MONTH" : "YEAR"),
    startDate: goal?.startDate.toString() ?? parent?.startDate.toString() ?? "",
    dueDate: goal?.dueDate.toString() ?? parent?.dueDate.toString() ?? "",
    parentGoalId: goal?.parentGoalId ?? parent?.id ?? null,
    priority: goal?.priority ?? 2,
    mode: goal?.mode ?? "MANUAL",
    targetValue: goal?.targetValue?.toString() ?? "",
    currentValue: goal?.currentValue?.toString() ?? "0",
    unit: goal?.unit ?? "",
    metricId: goal?.metricId ?? null,
    weight: goal?.weight ?? "",
  };
}
const draft = ref(draftFor());
function start(goal?: Goal, parent?: Goal) {
  edited.value = goal;
  draft.value = draftFor(goal, parent);
  editId.value = goal?.id ?? newId();
  error.value = "";
}
async function run(change?: (goals: GoalService) => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { goals } = await openWorkspace();
    await change?.(goals);
    data.value = await goals.read();
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    error.value =
      message === "conflict"
        ? "目标已更新，请关闭表单后刷新重试。"
        : message || "目标读取或保存失败，请重试。";
  } finally {
    busy.value = false;
  }
}
onMounted(() => void run());
function save() {
  const id = editId.value;
  if (!id) return;
  const input = goalInput.safeParse({
    ...draft.value,
    targetValue: draft.value.targetValue || null,
    metricId: draft.value.mode === "METRIC" ? draft.value.metricId : null,
    weight:
      draft.value.parentGoalId && draft.value.weight !== ""
        ? Number(draft.value.weight)
        : null,
  });
  if (!input.success) {
    const issue = input.error.issues[0];
    error.value =
      issue.path[0] === "name"
        ? "请输入目标名称"
        : issue.path[0] === "startDate" || issue.path[0] === "dueDate"
          ? "请检查起止日期"
          : "请检查目标数值、单位和权重";
    return;
  }
  return run(async (goals) => {
    await goals.save(id, edited.value?.version ?? null, input.data);
    editId.value = undefined;
    await router.push({ name: "goal", params: { id } });
  });
}
function action(goal: Goal, name: Parameters<GoalService["change"]>[2]) {
  return run(async (goals) => {
    await goals.change(goal.id, goal.version, name);
    removal.value = undefined;
    if (name === "删除") await router.push("/goals");
  });
}
function link(project: EntityId, metric: EntityId | null, remove = false) {
  const goal = detail.value;
  if (!goal) return;
  return run(async (goals) => {
    await goals.link(goal.id, goal.version, project, metric, remove);
    projectId.value = undefined;
    metricId.value = undefined;
  });
}
</script>

<template>
  <header class="page-header">
    <RouterLink v-if="$route.params.id" to="/goals">返回目标</RouterLink>
    <h1>{{ detail?.name ?? "目标" }}</h1>
  </header>
  <p v-if="error && !editId && !removal" role="alert">
    {{ error }} <button @click="run()">刷新目标</button>
  </p>
  <p v-if="!data && busy" role="status">正在读取目标</p>
  <template v-if="data && !$route.params.id">
    <div class="actions">
      <button class="primary" @click="start()">新建目标</button>
      <label class="choice"
        ><input v-model="archive" type="checkbox" /> 显示已归档目标</label
      >
    </div>
    <p v-if="!data.goals.some((g) => archive || !g.archivedAt)">
      还没有目标。可先设定一个年度、季度或月度目标。
    </p>
    <ul class="action-list">
      <li
        v-for="g in data.goals.filter((row) => archive || !row.archivedAt)"
        :key="g.id"
        class="panel section-panel"
      >
        <RouterLink :to="{ name: 'goal', params: { id: g.id } }">{{
          g.name
        }}</RouterLink>
        <p>
          {{ periods[g.periodType] }} ·
          {{ g.archivedAt ? "已归档" : statuses[g.status] }} · 截止
          {{ g.dueDate }}
        </p>
        <p>
          {{
            g.progress.percent === null
              ? g.progress.reason
              : g.progress.percent + "%"
          }}
        </p>
      </li>
    </ul>
  </template>
  <p v-else-if="data && !detail">目标已删除或不存在。</p>
  <template v-if="detail && data">
    <section class="panel section-panel">
      <h2>目标概览</h2>
      <p>
        {{ periods[detail.periodType] }} · {{ detail.startDate }} 至
        {{ detail.dueDate }} ·
        {{ detail.archivedAt ? "已归档" : statuses[detail.status] }}
      </p>
      <p v-if="detail.description">{{ detail.description }}</p>
      <p v-if="detail.categoryId">
        {{ data.categories.find((c) => c.id === detail?.categoryId)?.name }}
      </p>
      <p>
        {{ modes[detail.mode] }} ·
        <strong>{{
          detail.progress.percent === null
            ? "进度待核算"
            : detail.progress.percent + "%"
        }}</strong>
      </p>
      <p v-if="detail.progress.actual !== null">
        当前 {{ detail.progress.actual }} {{ detail.progress.unit }}
      </p>
      <p v-if="detail.progress.reason">{{ detail.progress.reason }}</p>
      <div class="actions" :aria-busy="busy">
        <template v-if="!detail.archivedAt">
          <button class="primary" :disabled="busy" @click="start(detail)">
            编辑目标
          </button>
          <button
            v-if="detail.status !== 'DONE'"
            :disabled="busy"
            @click="action(detail, '完成')"
          >
            标记完成
          </button>
          <button
            :disabled="busy"
            @click="
              action(detail, detail.status === 'ACTIVE' ? '暂停' : '继续')
            "
          >
            {{ detail.status === "ACTIVE" ? "暂停" : "继续" }}
          </button>
          <button :disabled="busy" @click="action(detail, '归档')">归档</button>
        </template>
        <button v-else :disabled="busy" @click="action(detail, '恢复')">
          恢复
        </button>
        <button :disabled="busy" @click="removal = detail">删除目标</button>
      </div>
    </section>
    <section class="panel section-panel">
      <h2>目标分解</h2>
      <p
        v-for="parent in data.goals.filter(
          (g) => g.id === detail?.parentGoalId,
        )"
        :key="parent.id"
      >
        所属目标
        <RouterLink :to="{ name: 'goal', params: { id: parent.id } }">{{
          parent.name
        }}</RouterLink>
      </p>
      <ul>
        <li
          v-for="child in data.goals.filter(
            (g) => g.parentGoalId === detail?.id,
          )"
          :key="child.id"
        >
          <RouterLink :to="{ name: 'goal', params: { id: child.id } }">{{
            child.name
          }}</RouterLink>
          · {{ child.progress.percent ?? "待核算"
          }}{{ child.progress.percent === null ? "" : "%" }}
          <span v-if="child.weight"> · 权重 {{ child.weight }}</span>
        </li>
      </ul>
      <button
        v-if="detail.periodType !== 'MONTH' && !detail.archivedAt"
        @click="start(undefined, detail)"
      >
        拆解子目标
      </button>
    </section>
    <section :key="detail.id" class="panel section-panel">
      <h2>关联项目与指标</h2>
      <p v-if="!selectedLinks.length">从已有项目中选择与目标相关的学习路线。</p>
      <ul>
        <li v-for="l in selectedLinks" :key="l.id">
          <RouterLink
            v-if="data.projects.some((p) => p.id === l.projectId)"
            :to="{ name: 'project', params: { id: l.projectId } }"
            >{{
              data.projects.find((p) => p.id === l.projectId)?.title
            }}</RouterLink
          >
          <span v-else>项目已删除</span>
          <span v-if="l.metricId">
            ·
            {{
              data.metrics.find((m) => m.id === l.metricId)?.name ??
              "指标已删除"
            }}</span
          >
          <button
            v-if="!detail.archivedAt"
            :disabled="busy"
            @click="link(l.projectId, null, true)"
          >
            解除关联
          </button>
        </li>
      </ul>
      <form
        v-if="!detail.archivedAt && data.projects.length"
        class="form-fields"
        @submit.prevent="projectId && link(projectId, metricId ?? null)"
      >
        <label
          >学习项目
          <select v-model="projectId" required @change="metricId = undefined">
            <option :value="undefined" disabled>请选择</option>
            <option v-for="p in data.projects" :key="p.id" :value="p.id">
              {{ p.title }}
            </option>
          </select>
        </label>
        <label
          >项目汇总指标
          <select v-model="metricId">
            <option :value="undefined">暂不指定</option>
            <option
              v-for="m in data.metrics.filter((m) => m.projectId === projectId)"
              :key="m.id"
              :value="m.id"
            >
              {{ m.name }}（{{ m.unit }}）
            </option>
          </select>
        </label>
        <button :disabled="busy || !projectId">保存关联</button>
      </form>
    </section>
    <section class="panel section-panel">
      <h2>目标历史</h2>
      <RouterLink :to="{ path: '/reviews', query: { goal: detail.id } }"
        >撰写目标阶段复盘</RouterLink
      >
      <ol>
        <li
          v-for="entry in data.history.filter((h) => h.goalId === detail?.id)"
          :key="entry.id"
        >
          {{ new Date(entry.createdAt).toLocaleString() }} · {{ entry.action }}
          <span v-if="entry.percent !== null"> · {{ entry.percent }}%</span>
        </li>
      </ol>
    </section>
  </template>
  <GlassModal
    v-if="editId"
    :title="edited ? '编辑目标' : '新建目标'"
    :busy="busy"
    @close="
      editId = undefined;
      error = '';
    "
  >
    <form class="form-fields" @submit.prevent="save">
      <label
        >目标名称<input v-model="draft.name" required maxlength="200"
      /></label>
      <label
        >描述<textarea v-model="draft.description" maxlength="5000" />
      </label>
      <label
        >类别<select v-model="draft.categoryId">
          <option :value="null">无类别</option>
          <option v-for="c in data?.categories" :key="c.id" :value="c.id">
            {{ c.name }}
          </option>
        </select></label
      >
      <label
        >周期<select v-model="draft.periodType">
          <option v-for="p in goalPeriods" :key="p" :value="p">
            {{ periods[p] }}
          </option>
        </select></label
      >
      <label
        >开始日期<input v-model="draft.startDate" type="date" required
      /></label>
      <label
        >截止日期<input v-model="draft.dueDate" type="date" required
      /></label>
      <label
        >所属目标<select v-model="draft.parentGoalId">
          <option :value="null">独立目标</option>
          <option
            v-for="g in data?.goals.filter(
              (g) =>
                goalPeriods.indexOf(g.periodType) <
                goalPeriods.indexOf(draft.periodType),
            )"
            :key="g.id"
            :value="g.id"
          >
            {{ g.name }}
          </option>
        </select></label
      >
      <label v-if="draft.parentGoalId"
        >子目标汇总权重<input
          v-model="draft.weight"
          type="number"
          min="1"
          max="10000"
      /></label>
      <label
        >优先级（4 最高）<input
          v-model.number="draft.priority"
          type="number"
          min="0"
          max="4"
          required
      /></label>
      <label
        >进度方式<select v-model="draft.mode">
          <option v-for="m in goalModes" :key="m" :value="m">
            {{ modes[m] }}
          </option>
        </select></label
      >
      <label v-if="draft.mode === 'METRIC'"
        >学习指标<select v-model="draft.metricId">
          <option :value="null">先保存目标，关联项目后可选</option>
          <option v-for="m in choices" :key="m.id" :value="m.id">
            {{ m.name }}（{{ m.unit }}）
          </option>
        </select></label
      >
      <label v-if="draft.mode !== 'CHILDREN'"
        >目标值<input v-model="draft.targetValue" inputmode="decimal"
      /></label>
      <label v-if="draft.mode === 'MANUAL'"
        >当前值<input v-model="draft.currentValue" inputmode="decimal" required
      /></label>
      <label v-if="draft.mode === 'MANUAL' || draft.mode === 'PROJECTS'"
        >单位<input v-model="draft.unit" maxlength="32"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">保存目标</button>
    </form>
  </GlassModal>
  <GlassModal
    v-if="removal"
    title="删除目标"
    :busy="busy"
    @close="
      removal = undefined;
      error = '';
    "
  >
    <p>
      删除「{{ removal.name }}」后，直属子目标将成为独立目标，关联项目会保留。
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button :disabled="busy" @click="action(removal, '删除')">
      确认删除目标
    </button>
  </GlassModal>
</template>
