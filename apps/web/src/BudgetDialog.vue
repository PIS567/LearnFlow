<script setup lang="ts">
import { ref, onMounted, shallowRef } from "vue";
import type { BudgetService } from "@learnflow/core";
import type { BudgetWeek } from "@learnflow/schemas";
import GlassModal from "./GlassModal.vue";
import { openWorkspace } from "./workspace";
const props = defineProps<{ date: string }>();
const emit = defineEmits<{ close: []; saved: [] }>();
type Model = Awaited<ReturnType<BudgetService["read"]>>;
const data = shallowRef<Model>(),
  busy = ref(false),
  error = ref("");
const days = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const week = ref<(number | string)[]>(days.map(() => ""));
const day = ref<number | string>("");
async function run(action?: (service: BudgetService) => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { budget } = await openWorkspace();
    await action?.(budget);
    data.value = await budget.read(props.date);
    week.value =
      data.value.current?.minutes.map((v) => v ?? "") ?? days.map(() => "");
    day.value =
      data.value.override && !data.value.override.deletedAt
        ? (data.value.override.minutes ?? "")
        : "";
    if (action) emit("saved");
  } catch {
    error.value = "预算保存或读取失败，请检查分钟数并重试。";
  } finally {
    busy.value = false;
  }
}
onMounted(() => void run());
function saveWeek() {
  return run((budget) => {
    const current = data.value?.current;
    const stamp = current ? current.id + ":" + current.version : null;
    return budget.saveWeek(
      week.value.map((v) => (v === "" ? null : Number(v))) as BudgetWeek,
      stamp,
    );
  });
}
function saveDate(clear: boolean) {
  return run((budget) =>
    budget.override(
      props.date,
      day.value === "" ? null : Number(day.value),
      data.value?.override?.version ?? null,
      clear,
    ),
  );
}
</script>
<template>
  <GlassModal title="学习时间预算" :busy="busy" @close="emit('close')">
    <p>分钟数留空表示不限，填 0 表示休息日。</p>
    <p v-if="error" role="alert">
      {{ error }} <button @click="run()">重新读取</button>
    </p>
    <form v-if="data" class="form-fields" @submit.prevent="saveWeek">
      <h3>每周模板</h3>
      <div class="line">
        <label v-for="(label, index) in days" :key="label"
          >{{ label }}
          <input
            v-model="week[index]"
            :aria-label="label + '预算（分钟）'"
            type="number"
            min="0"
            max="1440"
          />
        </label>
      </div>
      <button :disabled="busy">保存周预算模板</button>
    </form>
    <form
      v-if="data"
      class="form-fields section-panel"
      @submit.prevent="saveDate(false)"
    >
      <h3>{{ date }} 单日覆盖</h3>
      <p>
        生效预算 {{ data.minutes === null ? "不限" : data.minutes + " 分钟" }}
      </p>
      <label
        >单日预算（分钟）<input v-model="day" type="number" min="0" max="1440"
      /></label>
      <div class="actions">
        <button :disabled="busy">保存单日覆盖</button>
        <button
          v-if="data.override && !data.override.deletedAt"
          type="button"
          :disabled="busy"
          @click="saveDate(true)"
        >
          恢复周模板
        </button>
      </div>
    </form>
  </GlassModal>
</template>
