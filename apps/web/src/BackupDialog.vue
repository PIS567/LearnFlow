<script setup lang="ts">
import { ref, shallowRef } from "vue";
import type { BackupService } from "@learnflow/core";
import { BackupError } from "@learnflow/schemas";
import { openWorkspace, reloadWorkspace } from "./workspace";
import GlassModal from "./GlassModal.vue";
import CsvExport from "./CsvExport.vue";
defineEmits<{ close: [] }>();
const busy = ref(false),
  error = ref(""),
  done = ref(false);
const preview = shallowRef<Awaited<ReturnType<BackupService["preview"]>>>();
const labels = {
  categories: "类别",
  projects: "项目",
  nodes: "节点",
  dependencies: "前置依赖",
  batches: "批次回执",
  activities: "学习活动",
  allocations: "任务分配",
  reviews: "任务总结",
  occurrences: "任务执行",
  metrics: "指标",
  events: "事件",
  sessions: "计时",
  logs: "日志",
  goals: "目标",
  goalProjects: "目标项目关联",
  goalHistory: "目标历史",
  recurrenceRules: "周期规则",
  recurringExecutions: "周期执行",
  budgetTemplates: "周预算模板",
  budgetOverrides: "单日预算",
  planItems: "每日计划",
  reflections: "学习复盘",
};
async function run(work: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await work();
  } catch (e) {
    error.value =
      e instanceof BackupError
        ? e.message
        : "操作失败，请检查文件和本机空间后重试。";
  } finally {
    busy.value = false;
  }
}
function download() {
  return run(async () => {
    const text = await (await openWorkspace()).backup.exportJson();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([text], { type: "application/json" }),
    );
    link.download =
      "learnflow-" + new Date().toISOString().slice(0, 10) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  });
}
function select(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  return run(async () => {
    const { backup } = await openWorkspace();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    preview.value = await backup.preview(text);
  });
}
function restore() {
  const plan = preview.value;
  if (plan)
    return run(async () => {
      await plan.confirm();
      done.value = true;
    });
}
</script>
<template>
  <GlassModal
    title="数据管理"
    :busy="busy"
    @close="done ? reloadWorkspace() : $emit('close')"
  >
    <div v-if="done">
      <p role="status">已恢复到本机私人空间。请刷新其他已打开的页面。</p>
      <button class="primary" @click="reloadWorkspace">刷新查看</button>
    </div>
    <div v-else-if="preview" class="summary">
      <h3>恢复预览</h3>
      <p>备份时间 {{ new Date(preview.exportedAt).toLocaleString() }}</p>
      <p>目标为本机私人空间 {{ preview.target }}</p>
      <ul>
        <li v-for="(label, key) in labels" :key="key">
          {{ label }} {{ preview.counts[key] }}
        </li>
      </ul>
      <p v-if="preview.duplicate" role="status">数据已一致，无需重复恢复。</p>
      <p v-else>
        将替换初始类别并导入以上记录（含已删除历史），保留本机身份和设备。
      </p>
      <button
        class="secondary"
        :disabled="busy"
        @click="
          preview = undefined;
          error = '';
        "
      >
        取消
      </button>
      <button
        v-if="!preview.duplicate"
        class="primary"
        :disabled="busy"
        @click="restore"
      >
        确认恢复
      </button>
    </div>
    <template v-else>
      <CsvExport />
      <p>导出本机学习数据和删除历史。JSON 文件未加密，请妥善保存。</p>
      <button class="secondary" :disabled="busy" @click="download">
        导出 JSON 备份
      </button>
      <h3>从备份恢复</h3>
      <p>仅支持空白私人空间。选择文件后先核对内容，再确认写入。</p>
      <label
        >选择 JSON 备份<input
          type="file"
          accept=".json,application/json"
          :disabled="busy"
          @change="select"
      /></label>
    </template>
    <p v-if="busy" role="status">正在处理…</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </GlassModal>
</template>
<style scoped>
.summary {
  overflow-wrap: anywhere;
}
ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 0;
  list-style: none;
  gap: 0.5rem;
}
input {
  max-width: 100%;
}
button + button {
  margin-inline-start: 0.5rem;
}
</style>
