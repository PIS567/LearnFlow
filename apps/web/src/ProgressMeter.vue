<script setup lang="ts">
import type { ProgressService } from "@learnflow/core";
defineProps<{
  item: Awaited<ReturnType<ProgressService["read"]>>["summaries"][number];
}>();
</script>
<template>
  <div class="flow">
    <div class="line spread">
      <strong>{{ item.metric.name }}</strong><span
        >{{ item.actual ?? "暂无记录" }}
        <template v-if="item.metric.targetValue"
          >/ {{ item.metric.targetValue }}</template
        >
        {{ item.metric.unit }}
        <template v-if="item.percent !== null">
          · {{ item.percent }}%</template
        ></span
      >
    </div>
    <div v-if="item.percent !== null" aria-hidden="true" class="track">
      <span
        :style="{ width: Math.min(100, Math.max(0, item.percent)) + '%' }"
      ></span>
    </div>
    <span v-if="item.reached" class="pill">已达标 · 请自行核对任务</span>
  </div>
</template>
