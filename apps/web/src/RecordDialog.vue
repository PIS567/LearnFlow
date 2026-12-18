<script setup lang="ts">
import { ref, computed, shallowRef } from "vue";
import type { EntityId } from "@learnflow/shared-types";
import type { Metric } from "@learnflow/schemas";
import type { TaskRow } from "@learnflow/core";
import { newId, openWorkspace } from "./workspace";
import { localDate, problem } from "./record-utils";
import GlassModal from "./GlassModal.vue";
import ReflectionFields from "./ReflectionFields.vue";
const props = defineProps<{
  projectId: EntityId;
  title: string;
  task?: EntityId;
  date?: string;
  progressOnly?: boolean;
  full?: boolean;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();
const full = ref(props.full ?? false),
  detail = ref({
    result: "",
    mastery: null as number | null,
    questions: "",
    next: "",
  }),
  logId = newId();
const id = newId(),
  eventId = newId(),
  occurredAt = new Date().toISOString();
const rows = shallowRef<TaskRow[]>([]),
  metrics = shallowRef<Metric[]>([]),
  selected = ref<EntityId[]>(props.task ? [props.task] : []),
  minutes = ref(25),
  parts = ref<Record<string, number>>({}),
  partIds = new Map<string, EntityId>();
const content = ref(""),
  memo = ref(""),
  day = ref(props.date ?? localDate()),
  metricId = ref(""),
  value = ref(""),
  busy = ref(false),
  error = ref(""),
  ready = ref(false),
  target = ref<EntityId | "">("");
const metric = computed(() =>
  metrics.value.find((m) => m.id === metricId.value),
);
async function load() {
  try {
    const ws = await openWorkspace();
    rows.value = (await ws.tasks.read(props.projectId)).rows;
    metrics.value = (await ws.metrics.read(props.projectId)).items.filter(
      (m) => m.inputMode === "MANUAL",
    );
    metricId.value =
      (metrics.value.find((m) => m.isPrimary) ?? metrics.value[0])?.id ?? "";
    ready.value = true;
    error.value = "";
  } catch (e) {
    error.value = problem(e);
  }
}
void load();
async function submit() {
  if (busy.value || !ready.value) return;
  busy.value = true;
  error.value = "";
  try {
    const ws = await openWorkspace();
    const m = metric.value;
    const event =
      m && value.value.trim()
        ? {
            id: eventId,
            metricId: m.id,
            sourceKey: null,
            note: memo.value || null,
            value: value.value.trim(),
            nodeId: props.progressOnly
              ? target.value || null
              : selected.value.length === 1
                ? selected.value[0]
                : (selected.value.find((x) => x === target.value) ?? null),
            operation:
              m.aggregation === "SUM" ? ("ADD" as const) : ("SET" as const),
            occurredAt,
          }
        : undefined;
    if (props.progressOnly) {
      if (!event || !m) throw Error("请先配置手填指标并输入数值");
      await ws.progress.record(props.projectId, event, m.version);
    } else {
      const allocations = selected.value.map((taskId) => {
        if (!partIds.has(taskId)) partIds.set(taskId, newId());
        return {
          id: partIds.get(taskId)!,
          taskId,
          allocatedDurationSeconds:
            (selected.value.length === 1
              ? minutes.value
              : (parts.value[taskId] ?? 0)) * 60,
        };
      });
      const input = {
        id,
        projectId: props.projectId,
        logDate: day.value,
        content: content.value,
        memo: memo.value,
        startedAt: null,
        endedAt: null,
        durationSeconds: minutes.value * 60,
        allocations,
        event,
        metricVersion: m?.version,
      };
      if (full.value)
        await ws.journal.save(
          {
            id: logId,
            projectId: props.projectId,
            activityId: id,
            logDate: day.value,
            content: content.value,
            learnedContent: detail.value.result,
            mastery: detail.value.mastery,
            blockers: detail.value.questions,
            nextStep: detail.value.next,
          },
          input,
        );
      else await ws.learning.save(input);
    }
    emit("saved");
  } catch (e) {
    error.value = problem(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <GlassModal
    :title="progressOnly ? '记进度' : full ? '完整记录' : '快速记录'"
    :busy="busy"
    @close="emit('close')"
  >
    <form class="flow" @submit.prevent="submit">
      <strong>{{ title }}</strong>
      <template v-if="!progressOnly">
        <div class="duo">
          <label>学习日期<input v-model="day" type="date" required /></label
          ><label
            >学习时长（分钟）<input
              v-model="minutes"
              type="number"
              min="0"
              required
          /></label>
        </div>
        <button class="text-button" type="button" @click="full = !full">
          {{ full ? "切回快速记录" : "展开完整记录" }}</button><label
          >{{ full ? "学习内容" : "完成内容"
          }}<textarea v-model="content" :required="full" rows="2" />
        </label>
        <ReflectionFields v-if="full" v-model="detail" />
        <details v-if="rows.length" :open="!!task">
          <summary>关联任务（已选 {{ selected.length }} 项）</summary>
          <label v-for="row in rows" :key="row.id" class="choice"
            ><input v-model="selected" type="checkbox" :value="row.id" />{{
              row.title
            }}</label
          >
          <template v-if="selected.length > 1"
            ><label v-for="key in selected" :key="key"
              >{{ rows.find((t) => t.id === key)?.title }} 分配分钟<input
                v-model="parts[key]"
                type="number"
                min="0"
                placeholder="0"
            /></label>
            <label
              >成果归属<select v-model="target">
                <option value="">仅计项目</option>
                <option v-for="key in selected" :key="key" :value="key">
                  {{ rows.find((t) => t.id === key)?.title }}
                </option>
              </select></label
            ></template
          >
        </details></template
      >
      <label v-if="progressOnly && rows.length"
        >成果归属<select v-model="target">
          <option value="">仅计项目</option>
          <option v-for="row in rows" :key="row.id" :value="row.id">
            {{ row.title }}
          </option>
        </select></label
      >
      <label>简单备注<input v-model="memo" /></label>
      <template v-if="metrics.length">
        <label
          >记录指标<select v-model="metricId" @change="value = ''">
            <option v-for="m in metrics" :key="m.id" :value="m.id">
              {{ m.name }}
            </option>
          </select></label
        >
        <label v-if="metric"
          >{{ metric.aggregation === "SUM" ? "本次增加" : "本次测得" }}（{{
            metric.unit
          }}）<input
            v-model="value"
            inputmode="decimal"
            :required="progressOnly"
            placeholder="留空不写进度"
        /></label>
      </template>
      <p v-else-if="ready" class="quiet">
        未设置手填指标，可在项目设置中添加。
      </p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="line spread">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="emit('close')"
        >
          取消
        </button>
        <button
          v-if="!ready && error"
          class="primary"
          type="button"
          @click="load"
        >
          重试</button
        ><button v-else class="primary" :disabled="busy || !ready">
          {{ busy ? "保存中…" : "保存记录" }}
        </button>
      </div>
    </form></GlassModal
  >
</template>
