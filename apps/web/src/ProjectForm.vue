<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from "vue";
import { projectInputSchema } from "@learnflow/schemas";
import type {
  LearningProject,
  LearningCategory,
  CategoryInput,
  EntityId,
} from "@learnflow/shared-types";
import GlassModal from "./GlassModal.vue";
import CategoryDialog from "./CategoryDialog.vue";
import { newId } from "./workspace";
import { statusLabels, projectMessage, type Workspace } from "./project-view";
const props = defineProps<{
  workspace: Workspace;
  categories: LearningCategory[];
  project?: LearningProject;
}>();
const emit = defineEmits<{
  close: [];
  saved: [LearningProject];
  category: [LearningCategory];
  conflict: [];
}>();
const original = props.project;
const projectId = original?.id ?? newId();
const title = ref(original?.title ?? ""),
  categoryId = ref(original?.categoryId ?? props.categories[0]?.id),
  goal = ref(original?.goal ?? ""),
  description = ref(original?.description ?? ""),
  status = ref(original?.status ?? "ACTIVE"),
  startDate = ref(original?.startDate?.toString() ?? ""),
  targetDate = ref(original?.targetDate?.toString() ?? ""),
  priority = ref(original?.priority ?? 0),
  tags = ref(original?.tags.join("，") ?? "");
const busy = ref(false),
  error = ref(""),
  invalid = ref(""),
  advanced = ref(false);
const categoryDraft = shallowRef<EntityId>(),
  categoryBusy = ref(false),
  categoryError = ref("");
const selected = computed(() =>
  props.categories.find((c) => c.id === categoryId.value),
);
async function saveCategory(input: CategoryInput) {
  if (categoryBusy.value || !categoryDraft.value) return;
  categoryBusy.value = true;
  categoryError.value = "";
  try {
    const saved = await props.workspace.categories.create(
      categoryDraft.value,
      input,
    );
    emit("category", saved);
    categoryId.value = saved.id;
    categoryDraft.value = undefined;
  } catch (err) {
    categoryError.value =
      err instanceof Error && err.message === "duplicate-name"
        ? "此名称已被使用。"
        : "类别保存失败，请重试。";
  } finally {
    categoryBusy.value = false;
  }
}
function newCategory() {
  categoryDraft.value = newId();
  categoryError.value = "";
}
async function submit() {
  if (busy.value) return;
  error.value = "";
  invalid.value = "";
  const input = projectInputSchema.safeParse({
    title: title.value,
    categoryId: categoryId.value,
    goal: goal.value.trim() || null,
    description: description.value.trim() || null,
    status: status.value,
    priority: priority.value,
    startDate: startDate.value || null,
    targetDate: targetDate.value || null,
    tags:
      original && tags.value === original.tags.join("，")
        ? original.tags
        : tags.value
            .split(/[,，]/)
            .map((t) => t.trim())
            .filter(Boolean),
  });
  if (!input.success) {
    const field = String(input.error.issues[0].path[0]);
    invalid.value = field;
    error.value =
      field === "targetDate"
        ? "目标日期不能早于起始日期。"
        : field === "title"
          ? "请输入 1–200 字的项目名称。"
          : "请检查项目字段。";
    if (["priority", "targetDate", "startDate"].includes(field))
      advanced.value = true;
    await nextTick();
    document.getElementById("project-" + field)?.focus();
    return;
  }
  busy.value = true;
  try {
    // Attributes are managed separately from the basic form.
    const fields = { ...input.data, attributes: undefined };
    const saved = original
      ? await props.workspace.projects.edit(projectId, original.version, fields)
      : await props.workspace.projects.create(projectId, fields);
    emit("saved", saved);
  } catch (err) {
    error.value = projectMessage(err);
    if (err instanceof Error && err.message === "conflict") emit("conflict");
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <GlassModal
    :title="original ? '编辑项目' : '新建项目'"
    :busy="busy || categoryBusy"
    @close="$emit('close')"
  >
    <form @submit.prevent="submit">
      <fieldset :disabled="busy">
        <label
          >项目名称<input
            id="project-title"
            v-model="title"
            maxlength="200"
            required
            autofocus
            :aria-invalid="invalid === 'title'"
            :aria-describedby="
              invalid === 'title' ? 'project-error' : undefined
            "
        /></label>
        <label for="project-categoryId">学习类别</label
        ><select id="project-categoryId" v-model="categoryId" required>
          <option v-for="c in categories" :key="c.id" :value="c.id">
            {{ c.name }}
          </option>
        </select>
        <button type="button" class="text-button" @click="newCategory">
          新建学习类别
        </button>
        <label>学习目标<textarea v-model="goal" rows="2" /></label>
        <details
          :open="advanced"
          @toggle="advanced = ($event.target as HTMLDetailsElement).open"
        >
          <summary>更多设置</summary>
          <div class="fields">
            <label for="project-status">项目状态</label
            ><select id="project-status" v-model="status">
              <template v-for="(label, key) in statusLabels" :key="key"
                ><option v-if="key !== 'ARCHIVED'" :value="key">
                  {{ label }}
                </option></template
              >
            </select>
            <div class="form-pair">
              <label
                >起始日期<input
                  id="project-startDate"
                  v-model="startDate"
                  type="date" /></label
              ><label
                >目标日期<input
                  id="project-targetDate"
                  v-model="targetDate"
                  type="date"
                  :aria-invalid="invalid === 'targetDate'"
                  :aria-describedby="
                    invalid === 'targetDate' ? 'project-error' : undefined
                  "
              /></label>
            </div>
            <label
              >优先级<input
                id="project-priority"
                v-model.number="priority"
                type="number"
                required
                min="-32768"
                max="32767"
            /></label>
            <label>标签（逗号分隔）<input v-model="tags" /></label
            ><label>项目说明<textarea v-model="description" rows="2" /></label>
            <p v-if="selected && !original">
              类别模板：{{ selected.template.metric.name }}（{{
                selected.template.metric.unit
              }}）<br />初始任务：{{
                selected.template.tasks.join("、") || "无"
              }}
            </p>
          </div>
        </details>
      </fieldset>
      <p v-if="error" id="project-error" class="error" role="alert">
        {{ error }}
      </p>
      <footer class="dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="$emit('close')"
        >
          取消</button
        ><button class="primary" :disabled="busy">
          {{ busy ? "保存中…" : "保存项目" }}
        </button>
      </footer>
    </form>
    <CategoryDialog
      v-if="categoryDraft"
      :saving="categoryBusy"
      :error="categoryError"
      @close="categoryDraft = undefined"
      @save="saveCategory"
    />
  </GlassModal>
</template>
