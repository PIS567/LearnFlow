<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import { useRoute } from "vue-router";
import { addDays, businessDay, dateInZone } from "@learnflow/core";
import type { RecurringService } from "@learnflow/core";
import {
  recurrenceFrequency,
  recurrenceInput,
  type RecurrenceInput,
} from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import GlassModal from "./GlassModal.vue";
import { newId, openWorkspace } from "./workspace";
type Model = Awaited<ReturnType<RecurringService["read"]>>;
const route = useRoute();
const today = businessDay(new Date().toISOString());
const day = ref<string>(today),
  data = shallowRef<Model>();
const edited = shallowRef<Model["items"][number]>(),
  ruleId = shallowRef<EntityId>();
const pending = shallowRef<{
  task: EntityId;
  date: string;
  id: EntityId;
  activity: EntityId | null;
}>();
const chosenActivities = ref<Record<string, EntityId | null>>({});
const error = ref(""),
  busy = ref(false);
const frequencyLabels = {
  DAILY: "每日",
  WEEKLY: "每周",
  MONTHLY: "每月",
  INTERVAL: "自定义间隔",
};
const labels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const defaults: RecurrenceInput = {
  frequency: "WEEKLY",
  mode: "FLEXIBLE",
  interval: 1,
  count: 3,
  weekdays: [1, 3, 5],
  effectiveOn: today,
  endsOn: null,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  paused: false,
};
const draft = ref<RecurrenceInput>({ ...defaults });
function edit(row: Model["items"][number]) {
  edited.value = row;
  error.value = "";
  const r = row.newest;
  const local = r ? dateInZone(new Date().toISOString(), r.timeZone) : today;
  const future = r && r.effectiveOn > local;
  ruleId.value = future ? r.id : newId();
  if (!r) {
    draft.value = { ...defaults };
    return;
  }
  const {
    frequency,
    mode,
    interval,
    count,
    weekdays,
    endsOn,
    timeZone,
    paused,
  } = r;
  const effectiveOn = future ? r.effectiveOn : addDays(local, 1);
  draft.value = {
    frequency,
    mode,
    interval,
    count,
    weekdays: [...weekdays],
    effectiveOn,
    endsOn: endsOn && endsOn >= effectiveOn ? endsOn : null,
    timeZone,
    paused,
  };
}
async function run(write?: (service: RecurringService) => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { recurring } = await openWorkspace();
    await write?.(recurring);
    data.value = await recurring.read(day.value);
  } catch (e) {
    error.value =
      e instanceof Error && e.message !== "conflict"
        ? e.message
        : "周期任务已更新，请重新读取。";
  } finally {
    busy.value = false;
  }
}
onMounted(() => void run());
function save() {
  const row = edited.value,
    id = ruleId.value;
  if (!row || !id) return;
  const input = recurrenceInput.safeParse({
    ...draft.value,
    endsOn: draft.value.endsOn || null,
  });
  if (!input.success) {
    error.value = "请检查生效日期、时区、目标次数和星期设置。";
    return;
  }
  return run(async (service) => {
    await service.setRule(id, row.task.id, row.newest ?? null, input.data);
    edited.value = undefined;
  });
}
function execute(task: EntityId) {
  const activity = chosenActivities.value[task] ?? null;
  if (
    pending.value?.task !== task ||
    pending.value.date !== day.value ||
    pending.value.activity !== activity
  )
    pending.value = { task, date: day.value, id: newId(), activity };
  const request = pending.value;
  return run(async (service) => {
    await service.record(
      request.id,
      request.task,
      request.date,
      request.activity,
    );
    chosenActivities.value[task] = null;
    pending.value = undefined;
  });
}
</script>
<template>
  <h1>周期任务</h1>
  <label
    >计入日期
    <input v-model="day" type="date" :disabled="busy" @change="day && run()"
  /></label>
  <p v-if="error && !edited" role="alert">
    {{ error }} <button @click="run()">重新读取</button>
  </p>
  <p v-if="data && !data.items.length">
    请到项目的学习路线中添加重复任务。
    <RouterLink to="/projects">打开项目</RouterLink>
  </p>
  <section
    v-for="row in data?.items"
    :key="row.task.id"
    class="panel section-panel"
  >
    <h2>{{ row.task.title }}</h2>
    <p>
      <RouterLink
        :to="{ name: 'project', params: { id: row.task.projectId } }"
        >{{ row.task.project }}</RouterLink
      >
    </p>
    <p v-if="route.query.task === row.task.id && !row.rule">
      先为这个任务设置周期。
    </p>
    <p v-if="row.period">
      {{ row.period.start }} 至 {{ row.period.end }} ·
      {{ row.rule?.timeZone }} · 已执行 {{ row.period.actual }} 次 / 目标
      {{ row.period.target }} 次 · 超额 {{ row.period.extra }} 次
    </p>
    <p v-else-if="row.newest">
      最近修订 {{ row.newest.effectiveOn }} 生效{{
        row.newest.paused ? "，暂停" : ""
      }}。
    </p>
    <div class="actions">
      <button :disabled="busy" @click="edit(row)">
        {{ row.newest ? "修订规则" : "设置规则" }}
      </button>
      <label v-if="row.period?.scheduled && row.activities.length"
        >关联实际学习活动
        <select v-model="chosenActivities[row.task.id]">
          <option :value="null">独立记录一次执行</option>
          <option v-for="a in row.activities" :key="a.id" :value="a.id">
            {{ a.logDate }} · {{ a.content || "专注" }} ·
            {{ a.durationSeconds }} 秒
          </option>
        </select>
      </label>
      <button
        v-if="row.period?.scheduled && day <= row.today"
        :disabled="busy"
        @click="execute(row.task.id)"
      >
        {{ day < row.today ? "记录补做" : "记录一次执行" }}
      </button>
      <RouterLink
        :to="{
          path: '/focus',
          query: { project: row.task.projectId, task: row.task.id },
        }"
        >开始专注</RouterLink
      >
    </div>
    <details v-if="row.history.length">
      <summary>执行记录</summary>
      <ul>
        <li v-for="entry in row.history" :key="entry.id">
          计入 {{ entry.creditDate }} · 记录于
          {{ new Date(entry.occurredAt).toLocaleString() }}
          <button
            :disabled="busy"
            @click="run((svc) => svc.withdraw(entry.id, entry.version))"
          >
            撤回
          </button>
        </li>
      </ul>
    </details>
  </section>
  <GlassModal
    v-if="edited"
    :title="'周期规则 · ' + edited.task.title"
    :busy="busy"
    @close="
      edited = undefined;
      error = '';
    "
  >
    <form class="form-fields" @submit.prevent="save">
      <label
        >执行方式<select v-model="draft.mode">
          <option value="FIXED">固定日期</option>
          <option value="FLEXIBLE">弹性次数</option>
        </select></label
      >
      <label
        >频率<select v-model="draft.frequency">
          <option v-for="f in recurrenceFrequency" :key="f" :value="f">
            {{ frequencyLabels[f] }}
          </option>
        </select></label
      >
      <label v-if="draft.frequency === 'INTERVAL'"
        >间隔天数<input
          v-model.number="draft.interval"
          type="number"
          min="1"
          max="366"
          required
      /></label>
      <label v-if="draft.mode === 'FLEXIBLE'"
        >每周期目标次数<input
          v-model.number="draft.count"
          type="number"
          min="1"
          max="365"
          required
      /></label>
      <fieldset v-if="draft.frequency === 'WEEKLY'">
        <legend>{{ draft.mode === "FIXED" ? "执行星期" : "建议星期" }}</legend>
        <label v-for="(label, n) in labels" :key="label" class="choice"
          ><input v-model="draft.weekdays" type="checkbox" :value="n + 1" />{{
            label
          }}</label
        >
      </fieldset>
      <label
        >生效日期<input v-model="draft.effectiveOn" type="date" required
      /></label>
      <label>结束日期<input v-model="draft.endsOn" type="date" /></label>
      <label>规则时区<input v-model="draft.timeZone" required /></label>
      <label class="choice"
        ><input v-model="draft.paused" type="checkbox" />自生效日期暂停</label
      >
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">保存周期规则</button>
    </form>
  </GlassModal>
</template>
