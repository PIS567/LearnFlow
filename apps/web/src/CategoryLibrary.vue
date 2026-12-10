<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from "vue";
import { ArrowUpRight, Plus, Shapes } from "@lucide/vue";
import { CategoryError, type CategoryService } from "@learnflow/core";
import type {
  CategoryInput,
  EntityId,
  LearningCategory,
} from "@learnflow/shared-types";
import { StorageError } from "@learnflow/storage";
import { newId, openCategories } from "./workspace";
import { icons } from "./icons";
import CategoryDialog from "./CategoryDialog.vue";

let service: CategoryService;
const rows = shallowRef<LearningCategory[]>([]);
const loading = ref(true),
  loadError = ref(false);
const mode = ref<"system" | "custom">("system");
const system = computed(() => rows.value.filter((c) => c.isSystem));
const custom = computed(() => rows.value.filter((c) => !c.isSystem));
const visible = computed(() =>
  mode.value === "system" ? system.value : custom.value,
);
const selected = shallowRef<LearningCategory>();
const dialogOpen = ref(false),
  saving = ref(false),
  error = ref(""),
  notice = ref("");
let draftId: EntityId;
async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    service = await openCategories();
    rows.value = await service.list();
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}
onMounted(load);
function open(category?: LearningCategory) {
  draftId = category?.id ?? newId();
  selected.value = category;
  error.value = "";
  notice.value = "";
  dialogOpen.value = true;
}
function message(err: unknown) {
  if (err instanceof CategoryError) {
    if (err.code === "duplicate-name")
      return "此名称已被使用，请更换类别名称。";
    if (err.code === "invalid-template")
      return "请检查名称、指标和单位，并确认初始任务符合字数与数量限制。";
  }
  if (err instanceof StorageError && err.code === "conflict")
    return "类别已被修改。请复制需要保留的输入，取消后重新打开最新版本。";
  return "未能保存到本机。请检查浏览器存储空间后重试。";
}
async function save(input: CategoryInput) {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    const saved = selected.value
      ? await service.update(selected.value.id, selected.value.version, input)
      : await service.create(draftId, input);
    rows.value = [...rows.value.filter((c) => c.id !== saved.id), saved];
    mode.value = "custom";
    dialogOpen.value = false;
    notice.value = "“" + saved.name + "”已保存到本机。";
    await nextTick();
    document.getElementById("category-" + saved.id)?.focus();
  } catch (err) {
    error.value = message(err);
    if (err instanceof StorageError && err.code === "conflict") {
      try {
        rows.value = await service.list();
      } catch {
        /* Preserve the form and its original error. */
      }
    }
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <section aria-labelledby="page-title">
    <div class="page-head">
      <div>
        <h1 id="page-title">学习类别</h1>
        <p>按学习方式整理项目，为每个类别设定常用指标和初始任务。</p>
      </div>
      <button class="primary" :disabled="loading || loadError" @click="open()">
        <Plus :size="18" aria-hidden="true" />新建类别
      </button>
    </div>
    <p v-if="loading" role="status">正在打开私人空间…</p>
    <div v-else-if="loadError" role="alert" class="panel">
      <p>无法打开本机存储。请检查浏览器是否允许保存网站数据。</p>
      <button class="secondary" @click="load">重试</button>
    </div>
    <template v-else>
      <div class="filter-bar" role="group" aria-label="类别筛选">
        <button :aria-pressed="mode === 'system'" @click="mode = 'system'">
          内置类别 <span>{{ system.length }}</span>
        </button>
        <button :aria-pressed="mode === 'custom'" @click="mode = 'custom'">
          自定义类别 <span>{{ custom.length }}</span>
        </button>
      </div>
      <p v-if="notice" role="status" class="notice">{{ notice }}</p>
      <div v-if="visible.length" class="category-grid">
        <button
          v-for="category in visible"
          :id="'category-' + category.id"
          :key="category.id"
          class="category-card"
          :aria-label="(category.isSystem ? '查看' : '编辑') + category.name"
          @click="open(category)"
        >
          <span
            class="category-icon"
            :style="{ '--category-color': category.color }"
            ><component
              :is="icons[category.icon][0]"
              :size="23"
              aria-hidden="true"
          /></span>
          <span class="card-copy"
            ><strong>{{ category.name }}</strong
            ><small
              >{{ category.template.metric.name }} ·
              {{ category.template.metric.unit }}</small
            ></span
          >
          <ArrowUpRight class="card-arrow" :size="17" aria-hidden="true" />
        </button>
      </div>
      <div v-else class="empty panel">
        <Shapes :size="28" aria-hidden="true" />
        <h2>还没有自定义类别</h2>
        <p>用“新建类别”添加自己的学习方式。</p>
      </div>
    </template>
    <CategoryDialog
      v-if="dialogOpen"
      :category="selected"
      :saving="saving"
      :error="error"
      @save="save"
      @close="dialogOpen = false"
    />
  </section>
</template>
