<script setup lang="ts">
import { ref, shallowRef } from "vue";
import { Download, Upload } from "@lucide/vue";
import { exportBackup, parseBackup, restoreBackup } from "../db";
import type { BackupPayload } from "../types";
import GlassModal from "./GlassModal.vue";

const emit = defineEmits<{ close: []; restored: [] }>();

const busy = ref(false);
const error = ref("");
const notice = ref("");
const pending = shallowRef<BackupPayload | null>(null);

async function handleExport() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    const payload = await exportBackup();
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `learnflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    notice.value = "备份文件已导出。";
  } catch {
    error.value = "导出失败，请稍后重试。";
  } finally {
    busy.value = false;
  }
}

async function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  error.value = "";
  notice.value = "";
  try {
    const text = await file.text();
    pending.value = parseBackup(text);
  } catch (err) {
    pending.value = null;
    error.value = err instanceof Error ? err.message : "无法读取备份文件。";
  }
}

async function handleRestore() {
  if (!pending.value || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await restoreBackup(pending.value);
    pending.value = null;
    notice.value = "数据已恢复，正在刷新页面…";
    emit("restored");
    setTimeout(() => window.location.reload(), 400);
  } catch {
    error.value = "恢复失败，原数据未受影响。";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <GlassModal title="数据备份与恢复" :busy="busy" @close="$emit('close')">
    <div v-if="pending" class="backup-preview">
      <h3>确认恢复此备份？</h3>
      <p class="muted">
        导出时间：{{ new Date(pending.exportedAt).toLocaleString() }}
      </p>
      <ul class="backup-counts">
        <li>学习项目：{{ pending.data.projects.length }}</li>
        <li>学习任务：{{ pending.data.tasks.length }}</li>
        <li>进度记录：{{ pending.data.progressLogs.length }}</li>
        <li>专注会话：{{ pending.data.focusSessions.length }}</li>
      </ul>
      <p class="warning-text">恢复将用备份内容替换当前浏览器中的全部数据。</p>
      <div class="dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="pending = null"
        >
          取消
        </button>
        <button
          type="button"
          class="primary"
          :disabled="busy"
          @click="handleRestore"
        >
          确认恢复
        </button>
      </div>
    </div>

    <template v-else>
      <p class="muted">
        所有学习数据均保存在当前浏览器 IndexedDB
        中，不会上传至任何服务器。建议定期导出备份。
      </p>
      <div class="backup-actions">
        <button
          type="button"
          class="primary"
          :disabled="busy"
          @click="handleExport"
        >
          <Download :size="16" aria-hidden="true" />
          导出 JSON 备份
        </button>
        <label class="secondary file-label">
          <Upload :size="16" aria-hidden="true" />
          选择备份文件恢复
          <input
            type="file"
            accept=".json,application/json"
            hidden
            :disabled="busy"
            @change="handleFileSelect"
          />
        </label>
      </div>
    </template>

    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
  </GlassModal>
</template>
