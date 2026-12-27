<script setup lang="ts">
import { ref, watch } from "vue";
import { createProject, updateProject } from "../db";
import {
  CATEGORIES,
  getCategoryPreset,
  METRIC_MODE_LABELS,
  STATUS_LABELS,
} from "../domain";
import type { CategoryId, MetricMode, Project, ProjectStatus } from "../types";
import GlassModal from "./GlassModal.vue";

const props = defineProps<{ project?: Project }>();
const emit = defineEmits<{ close: []; saved: [project: Project | null] }>();

const isEdit = Boolean(props.project);
const title = ref(props.project?.title ?? "");
const category = ref<CategoryId>(props.project?.category ?? "reading");
const goal = ref(props.project?.goal ?? "");
const status = ref<ProjectStatus>(props.project?.status ?? "ACTIVE");

const initialPreset = getCategoryPreset(category.value);
const metricName = ref(
  props.project?.metricName ?? initialPreset.defaultMetricName,
);
const metricUnit = ref(props.project?.metricUnit ?? initialPreset.defaultUnit);
const metricMode = ref<MetricMode>(
  props.project?.metricMode ?? initialPreset.defaultMode,
);
const metricTarget = ref<string | number>(
  props.project?.metricTarget !== null &&
    props.project?.metricTarget !== undefined
    ? String(props.project.metricTarget)
    : "",
);

const busy = ref(false);
const error = ref("");

watch(category, (next) => {
  if (isEdit) return;
  const preset = getCategoryPreset(next);
  metricName.value = preset.defaultMetricName;
  metricUnit.value = preset.defaultUnit;
  metricMode.value = preset.defaultMode;
});

async function submit() {
  if (busy.value) return;
  const trimmedTitle = title.value.trim();
  if (!trimmedTitle) {
    error.value = "请输入项目名称。";
    return;
  }
  const rawTarget = String(metricTarget.value ?? "").trim();
  const parsedTarget = rawTarget === "" ? null : Number(rawTarget);
  if (
    parsedTarget !== null &&
    (!Number.isFinite(parsedTarget) || parsedTarget <= 0)
  ) {
    error.value = "目标数值请填写大于 0 的数字，或留空。";
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    const fields = {
      title: trimmedTitle,
      category: category.value,
      goal: goal.value.trim(),
      status: status.value,
      metricName: metricName.value.trim() || "完成进度",
      metricUnit: metricUnit.value.trim() || "项",
      metricMode: metricMode.value,
      metricTarget: parsedTarget,
    };
    if (props.project) {
      await updateProject(props.project.id, fields);
      emit("saved", null);
    } else {
      const created = await createProject(fields);
      emit("saved", created);
    }
  } catch {
    error.value = "保存失败，请重试。";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <GlassModal
    :title="isEdit ? '编辑学习项目' : '新建学习项目'"
    :busy="busy"
    @close="$emit('close')"
  >
    <form @submit.prevent="submit">
      <fieldset :disabled="busy">
        <label>
          项目名称
          <input
            v-model="title"
            placeholder="例如：精读《深入理解计算机系统》"
            maxlength="120"
            required
            autofocus
          />
        </label>

        <div class="form-pair">
          <label>
            学习类别
            <select v-model="category">
              <option v-for="c in CATEGORIES" :key="c.id" :value="c.id">
                {{ c.name }}
              </option>
            </select>
          </label>
          <label v-if="isEdit">
            项目状态
            <select v-model="status">
              <option
                v-for="(label, key) in STATUS_LABELS"
                :key="key"
                :value="key"
              >
                {{ label }}
              </option>
            </select>
          </label>
        </div>

        <label>
          一句话目标（可选）
          <input
            v-model="goal"
            placeholder="例如：读完全书并完成前 5 个实验"
            maxlength="240"
          />
        </label>

        <h3>主进度指标</h3>
        <div class="form-pair">
          <label>
            指标名称
            <input v-model="metricName" placeholder="已读页数 / 模考分数" />
          </label>
          <label>
            单位
            <input v-model="metricUnit" placeholder="页 / 章 / 分 / 题" />
          </label>
        </div>

        <div class="form-pair">
          <label>
            统计方式
            <select v-model="metricMode">
              <option
                v-for="(label, key) in METRIC_MODE_LABELS"
                :key="key"
                :value="key"
              >
                {{ label }}
              </option>
            </select>
          </label>
          <label>
            目标值（可选）
            <input
              v-model="metricTarget"
              type="number"
              step="any"
              min="0.01"
              placeholder="例如：300"
            />
          </label>
        </div>
      </fieldset>

      <p v-if="error" role="alert" class="error">{{ error }}</p>

      <div class="dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="$emit('close')"
        >
          取消
        </button>
        <button type="submit" class="primary" :disabled="busy">
          {{ busy ? "保存中…" : isEdit ? "保存修改" : "创建项目" }}
        </button>
      </div>
    </form>
  </GlassModal>
</template>
