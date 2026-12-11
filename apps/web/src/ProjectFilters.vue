<script setup lang="ts">
import { ref, computed } from "vue";
import {
  projectStatuses,
  type LearningCategory,
  type LearningProject,
} from "@learnflow/shared-types";
import { filterProjects, statusLabels, type Filters } from "./project-view";
import GlassModal from "./GlassModal.vue";
const props = defineProps<{
  filters: Filters;
  categories: LearningCategory[];
  rows: LearningProject[];
  query: string;
}>();
defineEmits<{ close: []; apply: [Filters] }>();
const draft = ref<Filters>({
  categories: [...props.filters.categories],
  statuses: [...props.filters.statuses],
});
const count = computed(
  () => filterProjects(props.rows, props.query, draft.value).length,
);
</script>
<template>
  <GlassModal class="filter-sheet" title="筛选项目" @close="$emit('close')"
    ><fieldset>
      <legend>类别</legend>
      <div class="filter-options">
        <label class="choice" v-for="c in categories" :key="c.id"
          ><input type="checkbox" v-model="draft.categories" :value="c.id" />{{
            c.name
          }}</label
        >
      </div>
    </fieldset>
    <fieldset>
      <legend>状态</legend>
      <div class="filter-options">
        <label class="choice" v-for="s in projectStatuses" :key="s"
          ><input type="checkbox" v-model="draft.statuses" :value="s" />{{
            statusLabels[s]
          }}</label
        >
      </div>
    </fieldset>
    <footer class="dialog-actions">
      <button class="secondary" @click="$emit('close')">取消</button
      ><button class="primary" @click="$emit('apply', draft)">
        显示 {{ count }} 个项目
      </button>
    </footer></GlassModal
  >
</template>
