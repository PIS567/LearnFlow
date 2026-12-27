<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { Check, Copy, Sparkles } from "@lucide/vue";
import { buildAiPrompt, parseAiPlan, SAMPLE_AI_PLAN_JSON } from "../ai-plan";
import { importAiPlan } from "../db";
import { getCategoryPreset, METRIC_MODE_LABELS } from "../domain";
import type { ParsedAiPlan, Project } from "../types";
import GlassModal from "./GlassModal.vue";

const emit = defineEmits<{ close: []; imported: [project: Project] }>();

const topic = ref("");
const jsonText = ref("");
const copied = ref(false);
const busy = ref(false);
const error = ref("");
const preview = shallowRef<ParsedAiPlan | null>(null);

const groupedTasks = computed(() => {
  if (!preview.value) return [];
  const map = new Map<string, string[]>();
  for (const task of preview.value.tasks) {
    const key = task.stage || "学习任务";
    const list = map.get(key) ?? [];
    list.push(task.title);
    map.set(key, list);
  }
  return Array.from(map.entries()).map(([stage, titles]) => ({
    stage,
    titles,
  }));
});

async function copyPrompt() {
  const prompt = buildAiPrompt(topic.value);
  try {
    await navigator.clipboard.writeText(prompt);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    error.value = "剪贴板权限受限，请手动复制提示词。";
  }
}

function loadSample() {
  jsonText.value = SAMPLE_AI_PLAN_JSON;
  error.value = "";
  parsePreview();
}

function parsePreview() {
  error.value = "";
  try {
    preview.value = parseAiPlan(jsonText.value);
  } catch (err) {
    preview.value = null;
    error.value =
      err instanceof Error ? err.message : "解析失败，请检查 JSON 格式。";
  }
}

async function confirmImport() {
  if (!preview.value || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const project = await importAiPlan(preview.value);
    emit("imported", project);
  } catch {
    error.value = "创建项目失败，请重试。";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <GlassModal
    title="✨ AI 学习计划一键导入"
    :busy="busy"
    wide
    @close="$emit('close')"
  >
    <div v-if="preview" class="ai-preview">
      <div class="ai-preview-head">
        <span class="badge">{{
          getCategoryPreset(preview.category).name
        }}</span>
        <span class="badge badge-subtle">
          {{ preview.metricName }} ·
          {{ METRIC_MODE_LABELS[preview.metricMode] }}
          <template v-if="preview.metricTarget">
            · 目标 {{ preview.metricTarget }} {{ preview.metricUnit }}
          </template>
        </span>
      </div>
      <label>
        项目名称（可微调）
        <input v-model="preview.title" maxlength="120" />
      </label>
      <p v-if="preview.goal" class="muted">{{ preview.goal }}</p>

      <div class="ai-task-preview">
        <h4>将创建 {{ preview.tasks.length }} 条任务</h4>
        <div v-for="group in groupedTasks" :key="group.stage" class="ai-stage">
          <strong>{{ group.stage }}</strong>
          <ul>
            <li v-for="(t, idx) in group.titles" :key="idx">{{ t }}</li>
          </ul>
        </div>
      </div>

      <p v-if="error" role="alert" class="error">{{ error }}</p>

      <div class="dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="preview = null"
        >
          返回修改
        </button>
        <button
          type="button"
          class="primary"
          :disabled="busy"
          @click="confirmImport"
        >
          <Sparkles :size="16" aria-hidden="true" />
          {{ busy ? "导入中…" : "确认创建项目" }}
        </button>
      </div>
    </div>

    <div v-else class="ai-step">
      <p class="muted">
        无需配置 API Key。复制提示词发给 ChatGPT / DeepSeek / Claude，把返回的
        JSON 粘贴到下方即可一键建好项目、指标和任务清单。
      </p>

      <div class="ai-prompt-bar">
        <input
          v-model="topic"
          placeholder="可选：输入你想学的主题，如「雅思口语 7 分」"
        />
        <button type="button" class="secondary" @click="copyPrompt">
          <Check v-if="copied" :size="16" aria-hidden="true" />
          <Copy v-else :size="16" aria-hidden="true" />
          {{ copied ? "已复制提示词" : "复制提示词" }}
        </button>
        <button type="button" class="secondary" @click="loadSample">
          载入示例
        </button>
      </div>

      <label>
        粘贴 AI 输出的 JSON（支持直接粘贴带 ```json 代码块的整段回复）
        <textarea
          v-model="jsonText"
          rows="9"
          placeholder='{ "title": "...", "category": "reading", "metric": { ... }, "tasks": [ ... ] }'
        />
      </label>

      <p v-if="error" role="alert" class="error">{{ error }}</p>

      <div class="dialog-actions">
        <button type="button" class="secondary" @click="$emit('close')">
          取消
        </button>
        <button type="button" class="primary" @click="parsePreview">
          解析并预览
        </button>
      </div>
    </div>
  </GlassModal>
</template>
