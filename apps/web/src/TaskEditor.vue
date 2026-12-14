<script setup lang="ts">
import { ref } from "vue";
import type { TaskRow } from "@learnflow/core";
import type { TaskInput } from "@learnflow/schemas";
const props = defineProps<{ task?: TaskRow; busy: boolean }>();
const emit = defineEmits<{ save: [fields: TaskInput]; cancel: [] }>();
const t = props.task;
function localTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, -1);
}
const title = ref(t?.title ?? ""),
  description = ref(t?.description ?? ""),
  nodeType = ref(t?.nodeType ?? "TASK");
const execution = ref(t?.executionMode ?? "ONCE"),
  mode = ref(t?.leafMode ?? "MANUAL");
const due = ref(localTime(t?.dueAt)),
  minutes = ref<number | string>(t?.estimatedMinutes ?? ""),
  priority = ref(t?.priority ?? 0);
const criteria = t?.completionCriteria ?? {};
const standard = ref(typeof criteria.note === "string" ? criteria.note : "");
const items = ref(
  Array.isArray(criteria.items) ? criteria.items.join("\n") : "",
);
const target = ref(typeof criteria.target === "number" ? criteria.target : 1);
function submit() {
  const completionCriteria = { ...criteria };
  if (standard.value || typeof criteria.note === "string")
    completionCriteria.note = standard.value;
  if (mode.value === "CHECKLIST")
    completionCriteria.items = items.value
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
  if (mode.value === "METRIC") completionCriteria.target = target.value;
  emit("save", {
    title: title.value,
    description: description.value || null,
    nodeType: nodeType.value,
    executionMode: execution.value,
    leafMode: mode.value,
    completionCriteria,
    priority: priority.value,
    estimatedMinutes: minutes.value === "" ? null : Number(minutes.value),
    dueAt:
      due.value === localTime(t?.dueAt)
        ? (t?.dueAt ?? null)
        : due.value
          ? new Date(due.value).toISOString()
          : null,
  });
}
</script>
<template>
  <form @submit.prevent="submit">
    <fieldset :disabled="busy">
      <label
        >任务名称<input v-model="title" required maxlength="200" autofocus
      /></label>
      <div class="form-pair">
        <label
          >节点类型<select v-model="nodeType">
            <option value="STAGE">阶段</option>
            <option value="TASK">任务</option>
            <option value="MILESTONE">里程碑</option>
          </select></label
        >
        <label
          >执行方式<select v-model="execution">
            <option value="ONCE">一次性</option>
            <option value="RECURRING">重复</option>
          </select></label
        >
      </div>
      <small v-if="execution === 'RECURRING'"
        >仅保存重复任务定义，周期执行尚未开放。不能添加子任务。</small
      >
      <label>说明<textarea v-model="description" rows="2" /></label>
      <label
        >截止时间（本地）<input
          v-model="due"
          type="datetime-local"
          step="0.001"
      /></label>
      <div class="form-pair">
        <label
          >预计分钟<input
            v-model="minutes"
            type="number"
            min="0"
            max="2147483647"
        /></label>
        <label
          >优先级<input
            v-model="priority"
            type="number"
            required
            min="-32768"
            max="32767"
        /></label>
      </div>
      <label
        >叶子完成方式<select v-model="mode">
          <option value="MANUAL">手动完成</option>
          <option value="METRIC">指标达标后确认</option>
          <option value="CHECKLIST">验收清单确认</option>
        </select></label
      >
      <small v-if="t?.childCount"
        >有可见子任务时，须先完成子任务，再确认父任务。</small
      >
      <label v-if="mode === 'CHECKLIST'"
        >验收清单（每行一项）<textarea v-model="items" required rows="3" />
      </label>
      <label v-if="mode === 'METRIC'"
        >目标值<input
          v-model="target"
          type="number"
          step="any"
          required
          min="0"
      /></label>
      <label
        >完成标准<input
          v-model="standard"
          placeholder="例如，能独立讲解本章例题"
      /></label>
    </fieldset>
    <div class="dialog-actions">
      <button
        class="secondary"
        type="button"
        :disabled="busy"
        @click="emit('cancel')"
      >
        取消</button
      ><button class="primary" :disabled="busy">保存任务</button>
    </div>
  </form>
</template>
