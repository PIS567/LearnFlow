<script setup lang="ts">
import { onMounted, ref } from "vue";
import { X } from "@lucide/vue";
import { categoryIcons } from "@learnflow/shared-types";
import type { CategoryInput, LearningCategory } from "@learnflow/shared-types";
import { icons } from "./icons";
const props = defineProps<{
  category?: LearningCategory;
  saving: boolean;
  error: string;
}>();
const emit = defineEmits<{ close: []; save: [input: CategoryInput] }>();
const dialog = ref<HTMLDialogElement>();
const original = props.category;
const name = ref(original?.name ?? "");
const icon = ref(original?.icon ?? "book");
const color = ref(original?.color ?? "#5063AA");
const metric = ref(original?.template.metric.name ?? "");
const unit = ref(original?.template.metric.unit ?? "");
const kind = ref(original?.template.metric.kind ?? "COUNT");
const tasks = ref(original?.template.tasks.join("\n") ?? "");
onMounted(() => dialog.value?.showModal());
function close() {
  if (!props.saving) dialog.value?.close();
}
function submit() {
  if (props.saving) return;
  emit("save", {
    name: name.value,
    icon: icon.value,
    color: color.value,
    template: {
      version: 1,
      tasks: tasks.value
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
      metric: { name: metric.value, unit: unit.value, kind: kind.value },
    },
  });
}
</script>
<template>
  <dialog
    ref="dialog"
    aria-labelledby="dialog-title"
    @close="emit('close')"
    @cancel="saving && $event.preventDefault()"
  >
    <header class="dialog-head">
      <h2 id="dialog-title">
        {{
          original?.isSystem
            ? original.name
            : original
              ? "编辑类别"
              : "新建类别"
        }}
      </h2>
      <button
        type="button"
        class="icon-button"
        aria-label="关闭"
        :disabled="saving"
        @click="close"
      >
        <X aria-hidden="true" :size="20" />
      </button>
    </header>
    <template v-if="original?.isSystem">
      <dl class="template-detail">
        <dt>默认指标</dt>
        <dd>
          {{ original.template.metric.name }}（{{
            original.template.metric.unit
          }}）
        </dd>
        <dt>初始任务</dt>
        <dd v-for="task in original.template.tasks" :key="task">{{ task }}</dd>
      </dl>
      <footer class="dialog-actions">
        <button class="primary" @click="close">完成</button>
      </footer>
    </template>
    <form v-else @submit.prevent="submit">
      <fieldset :disabled="saving">
        <label
          >类别名称<input
            v-model="name"
            required
            maxlength="80"
            placeholder="例如：练琴"
            autofocus
        /></label>
        <div class="form-pair">
          <div class="field">
            <label for="category-icon">图标</label>
            <select id="category-icon" v-model="icon">
              <option v-for="key in categoryIcons" :key="key" :value="key">
                {{ icons[key][1] }}
              </option>
            </select>
          </div>
          <label>图标颜色<input v-model="color" type="color" /></label>
        </div>
        <h3>项目模板</h3>
        <label
          >默认指标<input
            v-model="metric"
            required
            maxlength="80"
            placeholder="例如：练习时长"
        /></label>
        <div class="form-pair">
          <div class="field">
            <label for="metric-kind">计量方式</label>
            <select id="metric-kind" v-model="kind">
              <option value="COUNT">数量</option>
              <option value="DURATION">时长</option>
            </select>
          </div>
          <label
            >单位<input
              v-model="unit"
              required
              maxlength="20"
              placeholder="例如：分钟"
          /></label>
        </div>
        <label
          >初始任务 <small>每行一项，最多 20 项，每项 120 字</small
          ><textarea v-model="tasks" rows="2" />
        </label>
      </fieldset>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <footer class="dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="saving"
          @click="close"
        >
          取消
        </button>
        <button class="primary" :disabled="saving">
          {{ saving ? "保存中…" : "保存类别" }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
