<script setup lang="ts">
import { ref } from "vue";
import type { Metric, MetricInput } from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import { openWorkspace, newId } from "./workspace";
import { problem } from "./record-utils";
const props = defineProps<{
  projectId: EntityId;
  items: Metric[];
  stamp: string;
  hasTemplate: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();
const error = ref(""),
  busy = ref(false),
  draft = ref<MetricInput>(),
  target = ref("");
let id = newId();
function edit(m?: Metric) {
  id = m?.id ?? newId();
  target.value = m?.targetValue ?? "";
  draft.value = {
    name: m?.name ?? "",
    unit: m?.unit ?? "页",
    metricType: m?.metricType ?? "COUNT",
    aggregation: m?.aggregation ?? "SUM",
    metricRole: m?.metricRole ?? "COMPLETION",
    inputMode: m?.inputMode ?? "MANUAL",
    targetValue: null,
    isPrimary: m?.isPrimary ?? !props.items.length,
  };
}
async function change(type: "init" | "save" | "primary" | "remove", key = id) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { metrics } = await openWorkspace();
    if (type === "init") await metrics.initialize(props.projectId, newId());
    else
      await metrics.apply(
        props.projectId,
        props.stamp,
        type === "save"
          ? {
              type,
              id: key,
              fields: { ...draft.value!, targetValue: target.value || null },
            }
          : { type, id: key },
      );
    draft.value = undefined;
    emit("changed");
  } catch (e) {
    error.value = problem(e);
  } finally {
    busy.value = false;
  }
}
function preset() {
  const m = draft.value!;
  const tasks = ["TASK", "MILESTONE"].includes(m.metricType);
  m.aggregation = ["PERCENT", "RATING", "SCORE"].includes(m.metricType)
    ? "LATEST"
    : "SUM";
  m.inputMode = tasks ? "TASKS" : "MANUAL";
  m.metricRole =
    m.metricType === "DURATION"
      ? "INVESTMENT"
      : m.metricType === "RATING"
        ? "MASTERY"
        : "COMPLETION";
  m.unit = types[m.metricType][1];
}
const types = {
  COUNT: ["数量", "页"],
  DURATION: ["时长", "分钟"],
  PERCENT: ["百分比", "%"],
  TASK: ["完成任务", "项"],
  RATING: ["自评", "级"],
  SCORE: ["分数", "分"],
  MILESTONE: ["里程碑", "个"],
  CHAPTER: ["章节", "章"],
};
</script>
<template>
  <section class="panel flow">
    <h2>学习指标</h2>
    <div v-for="m in items" :key="m.id" class="entry line">
      <strong>{{ m.name }} · {{ m.unit }}</strong
      ><span v-if="m.isPrimary" class="pill">主指标</span>
      <button
        v-else
        class="secondary"
        :disabled="busy"
        @click="change('primary', m.id)"
      >
        设为主指标
      </button>
      <button class="secondary" @click="edit(m)">编辑指标</button>
      <button
        class="text-button"
        :disabled="busy"
        @click="change('remove', m.id)"
      >
        移除指标
      </button>
    </div>
    <div class="line">
      <button
        v-if="!items.length && hasTemplate"
        class="primary"
        :disabled="busy"
        @click="change('init')"
      >
        使用类别模板
      </button>
      <button class="secondary" @click="edit()">新增指标</button>
    </div>
    <form v-if="draft" class="flow" @submit.prevent="change('save')">
      <div class="duo">
        <label>指标名称<input v-model="draft.name" required /></label
        ><label
          >指标类型<select v-model="draft.metricType" @change="preset">
            <option v-for="(v, k) in types" :key="k" :value="k">
              {{ v[0] }}
            </option>
          </select></label
        >
        <label>单位<input v-model="draft.unit" required /></label
        ><label
          >目标值<input
            v-model="target"
            inputmode="decimal"
            placeholder="可不设目标"
        /></label>
        <label
          >角色<select v-model="draft.metricRole">
            <option
              v-for="(v, k) in {
                COMPLETION: '完成度',
                INVESTMENT: '投入',
                MASTERY: '掌握',
                CUSTOM: '自定义',
              }"
              :key="k"
              :value="k"
            >
              {{ v }}
            </option>
          </select></label
        >
        <label
          >聚合方式<select v-model="draft.aggregation">
            <option
              v-for="(v, k) in {
                SUM: '累计',
                LATEST: '最新',
                AVERAGE: '平均',
                MAX: '最高',
                MIN: '最低',
              }"
              :key="k"
              :value="k"
            >
              {{ v }}
            </option>
          </select></label
        >
        <label
          >来源<select v-model="draft.inputMode">
            <option value="MANUAL">手填</option>
            <option value="TASKS">任务完成</option>
            <option value="TIMER">专注计时</option>
          </select></label
        >
      </div>
      <label class="choice"
        ><input v-model="draft.isPrimary" type="checkbox" />设为主指标</label
      >
      <div class="line">
        <button class="primary" :disabled="busy">保存指标</button
        ><button class="secondary" type="button" @click="draft = undefined">
          取消
        </button>
      </div>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
