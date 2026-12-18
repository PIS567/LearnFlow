<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useRoute } from "vue-router";
import { businessDateSchema } from "@learnflow/schemas";
import { addDays, businessDay, type PlannerService } from "@learnflow/core";
import type { PlanFields, PlanItem } from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import { newId, openWorkspace } from "./workspace";
import { duration } from "./record-utils";
import BudgetDialog from "./BudgetDialog.vue";
import GlassModal from "./GlassModal.vue";
import RecordDialog from "./RecordDialog.vue";
const props = defineProps<{ date: string }>();
const emit = defineEmits<{ recorded: [] }>();
const record = shallowRef<PlanItem>();
const route = useRoute();
const requested = businessDateSchema.safeParse(route.query.planDate);
const day = ref<string>(requested.success ? requested.data : props.date);
watch(
  () => props.date,
  (value) => {
    day.value = value;
    void load();
  },
);
const data = shallowRef<Awaited<ReturnType<PlannerService["read"]>>>();
const busy = ref(false),
  error = ref(""),
  feedback = ref("");
const options = ref(false),
  selected = ref<EntityId[]>([]),
  addTask = shallowRef<EntityId>(),
  budget = ref(false);
const edit = shallowRef<PlanItem>(),
  move = shallowRef<PlanItem>(),
  targetDate = ref("");
const draft = ref<PlanFields>({ minutes: 25, required: false, priority: 2 });
const labels = {
  PLANNED: "已安排",
  DONE: "已完成",
  CANCELLED: "已取消",
  MOVED: "已改期",
  OVERDUE: "保留逾期",
};
const sources = {
  MANUAL: "手动添加",
  RECOMMENDED: "已确认推荐",
  MOVED: "历史计划转入",
};
const ids = new Map<EntityId, EntityId>();
async function load(
  action?: (service: PlannerService) => Promise<void>,
  message?: string,
) {
  if (busy.value || !day.value) return;
  busy.value = true;
  error.value = "";
  feedback.value = "";
  try {
    const { planner } = await openWorkspace();
    await action?.(planner);
    data.value = await planner.read(day.value);
    if (message) feedback.value = message;
  } catch (e) {
    const reason = e instanceof Error ? e.message : "";
    error.value =
      reason === "conflict"
        ? "计划已被更新。请关闭弹窗并刷新。"
        : reason || "计划读取或保存失败，请重试。";
  } finally {
    busy.value = false;
  }
}
const refresh = () => void load();
onMounted(() => {
  refresh();
  window.addEventListener("focus", refresh);
});
onUnmounted(() => window.removeEventListener("focus", refresh));
function changeDate() {
  ids.clear();
  selected.value = [];
  addTask.value = undefined;
  options.value = false;
  refresh();
}
function confirm(source: "MANUAL" | "RECOMMENDED") {
  const state = data.value;
  if (!state) return;
  const candidates =
    source === "MANUAL"
      ? state.candidates.filter((c) => c.task.id === addTask.value)
      : state.suggestions.filter((c) => selected.value.includes(c.task.id));
  const items = candidates.map((c) => {
    const id = ids.get(c.task.id) ?? newId();
    ids.set(c.task.id, id);
    return {
      id,
      taskId: c.task.id,
      fields: { minutes: c.minutes, required: false, priority: 2 },
    };
  });
  return load(async (planner) => {
    await planner.confirm(day.value, items, source);
    for (const item of items) ids.delete(item.taskId);
    addTask.value = undefined;
    selected.value = [];
    options.value = false;
  }, "计划已保存");
}
function editItem(item: PlanItem) {
  edit.value = item;
  draft.value = {
    minutes: item.minutes,
    required: item.required,
    priority: item.priority,
  };
}
function saveEdits() {
  const item = edit.value;
  if (item)
    return load(async (planner) => {
      await planner.edit(item.id, item.version, draft.value);
      edit.value = undefined;
    }, "计划项已更新");
}
function settle(
  item: PlanItem,
  status: "DONE" | "CANCELLED" | "MOVED" | "OVERDUE",
  date?: string,
) {
  return load(async (planner) => {
    await planner.settle(item.id, item.version, status, date);
    move.value = undefined;
  }, "结算已保存");
}
function tomorrow(item: PlanItem) {
  const next = addDays(item.date, 1),
    today = businessDay(new Date().toISOString());
  return next < today ? today : next;
}
</script>
<template>
  <section class="panel flow" aria-label="每日学习计划" :aria-busy="busy">
    <div class="line spread">
      <h2>{{ day === props.date ? "今日计划" : "每日计划" }}</h2>
      <button class="secondary" @click="budget = true">时间预算</button>
    </div>
    <div class="line">
      <label
        >计划日期
        <input v-model="day" type="date" :disabled="busy" @change="changeDate"
      /></label>
      <RouterLink :to="{ path: '/calendar', query: { date: day } }"
        >学习日历</RouterLink
      >
    </div>
    <p v-if="error && !edit && !move" role="alert">
      {{ error }} <button @click="refresh">刷新计划</button>
    </p>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <template v-if="data?.date === day">
      <p>
        预算
        {{
          data.budget === null
            ? "不限"
            : data.budget === 0
              ? "休息日"
              : data.budget + " 分钟"
        }}
        · 已安排 {{ data.planned }} 分钟 · 实际 {{ duration(data.actual) }}
      </p>
      <p v-if="!data.items.length">这一天还没有已确认的安排。</p>
      <ol class="action-list">
        <li
          v-for="item in data.items"
          :key="item.id"
          class="panel section-panel"
        >
          <h3>{{ item.title }}</h3>
          <p>
            {{ labels[item.status] }} ·
            {{ item.required ? "必做 · " : "" }}优先级 {{ item.priority }} ·
            预计 {{ item.minutes }} 分钟 · 实际
            {{ duration(item.actualSeconds) }}
          </p>
          <p>
            {{ sources[item.source] }} ·
            <RouterLink
              :to="{ name: 'project', params: { id: item.projectId } }"
              >查看来源项目</RouterLink
            >
            <span v-if="item.movedTo"> · 已安排至 {{ item.movedTo }}</span>
          </p>
          <div
            v-if="item.status === 'PLANNED' || item.status === 'OVERDUE'"
            class="actions"
          >
            <RouterLink
              v-if="item.canStart"
              :to="{
                path: '/focus',
                query: { project: item.projectId, task: item.taskId },
              }"
              >开始专注</RouterLink
            >
            <button
              v-if="item.canStart && day <= props.date"
              :disabled="busy"
              @click="record = item"
            >
              补记本项
            </button>
            <button
              v-if="item.status === 'PLANNED'"
              :disabled="busy"
              @click="editItem(item)"
            >
              编辑安排
            </button>
            <button
              v-if="item.status === 'PLANNED'"
              :aria-label="'上移 ' + item.title"
              :disabled="busy"
              @click="load((p) => p.reorder(item.id, item.version, -1))"
            >
              上移
            </button>
            <button
              v-if="item.status === 'PLANNED'"
              :aria-label="'下移 ' + item.title"
              :disabled="busy"
              @click="load((p) => p.reorder(item.id, item.version, 1))"
            >
              下移
            </button>
            <button
              v-if="day <= props.date"
              :disabled="busy"
              @click="settle(item, 'DONE')"
            >
              完成本次
            </button>
            <button :disabled="busy" @click="settle(item, 'CANCELLED')">
              取消本次
            </button>
            <button
              :disabled="busy"
              @click="settle(item, 'MOVED', tomorrow(item))"
            >
              顺延
            </button>
            <button
              :disabled="busy"
              @click="
                move = item;
                targetDate = tomorrow(item);
              "
            >
              重新安排
            </button>
            <button
              v-if="item.status === 'PLANNED' && day <= props.date"
              :disabled="busy"
              @click="settle(item, 'OVERDUE')"
            >
              保留逾期
            </button>
          </div>
        </li>
      </ol>
      <template v-if="day >= props.date">
        <form class="actions" @submit.prevent="confirm('MANUAL')">
          <label
            >添加任务
            <select v-model="addTask">
              <option :value="undefined">选择任务</option>
              <option
                v-for="c in data.candidates.filter(
                  (c) =>
                    !c.blocked &&
                    !data?.items.some(
                      (i) =>
                        i.taskId === c.task.id &&
                        i.status !== 'CANCELLED' &&
                        i.status !== 'MOVED',
                    ),
                )"
                :key="c.task.id"
                :value="c.task.id"
              >
                {{ c.project.title }} · {{ c.task.title }}
              </option>
            </select></label
          >
          <button :disabled="busy || !addTask">加入计划</button>
        </form>
        <button
          v-if="!options"
          :disabled="busy"
          @click="
            options = true;
            selected = data.suggestions.map((c) => c.task.id);
          "
        >
          查看系统推荐
        </button>
        <form
          v-else
          class="form-fields"
          @submit.prevent="confirm('RECOMMENDED')"
        >
          <h3>待确认推荐</h3>
          <p v-if="!data.suggestions.length">
            当前预算和任务状态下没有推荐。仍可手动加入任务。
          </p>
          <label v-for="c in data.suggestions" :key="c.task.id" class="choice">
            <input v-model="selected" type="checkbox" :value="c.task.id" />
            <span
              >{{ c.task.title }} · {{ c.minutes }} 分钟
              <small>{{ c.reason }}</small></span
            >
          </label>
          <div class="actions">
            <button class="primary" :disabled="busy || !selected.length">
              确认所选推荐
            </button>
            <button type="button" @click="options = false">关闭推荐</button>
          </div>
        </form>
      </template>
    </template>
  </section>
  <BudgetDialog
    v-if="budget"
    :date="day"
    @close="budget = false"
    @saved="refresh"
  />
  <RecordDialog
    v-if="record"
    :title="record.title"
    :project-id="record.projectId"
    :task="record.taskId"
    :date="record.date"
    @close="record = undefined"
    @saved="
      record = undefined;
      emit('recorded');
      refresh();
    "
  />
  <GlassModal
    v-if="edit"
    title="编辑安排"
    :busy="busy"
    @close="
      edit = undefined;
      error = '';
    "
  >
    <form class="form-fields" @submit.prevent="saveEdits">
      <label
        >预计分钟数<input
          v-model.number="draft.minutes"
          type="number"
          min="0"
          max="1440"
          required
      /></label>
      <label
        >计划优先级<input
          v-model.number="draft.priority"
          type="number"
          min="0"
          max="4"
          required
      /></label>
      <label class="choice"
        ><input v-model="draft.required" type="checkbox" />设为必做</label
      >
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">保存安排</button>
    </form>
  </GlassModal>
  <GlassModal
    v-if="move"
    title="重新安排计划"
    :busy="busy"
    @close="
      move = undefined;
      error = '';
    "
  >
    <form
      class="form-fields"
      @submit.prevent="settle(move, 'MOVED', targetDate)"
    >
      <label
        >新计划日期<input
          v-model="targetDate"
          type="date"
          :min="tomorrow(move)"
          required
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">确认改期</button>
    </form>
  </GlassModal>
</template>
