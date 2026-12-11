<script setup lang="ts">
import { ref, shallowRef, watch } from "vue";
import type {
  LearningProject,
  LearningCategory,
} from "@learnflow/shared-types";
import { entityIdSchema } from "@learnflow/schemas";
import { openWorkspace } from "./workspace";
const props = defineProps<{ id: string }>();
const project = shallowRef<LearningProject>(),
  category = shallowRef<LearningCategory>();
const state = ref("loading");
let sequence = 0;
async function load() {
  const request = ++sequence;
  state.value = "loading";
  try {
    const id = entityIdSchema.safeParse(props.id);
    const ws = await openWorkspace();
    const record = id.success ? await ws.projects.get(id.data) : undefined;
    const cats = record ? await ws.categories.list() : [];
    if (request !== sequence) return;
    project.value = record;
    category.value = cats.find((c) => c.id === record?.categoryId);
    state.value = record ? "ready" : "missing";
  } catch {
    if (request === sequence) state.value = "error";
  }
}
watch(() => props.id, load, { immediate: true });
</script>
<template>
  <RouterLink to="/projects">返回项目</RouterLink>
  <section class="panel section-panel">
    <p v-if="state === 'loading'" role="status">正在读取项目…</p>
    <p v-else-if="state === 'error'" role="alert">
      读取失败。<button class="secondary" @click="load">重试</button>
    </p>
    <h1 v-else-if="state === 'missing'">项目已移除或不存在</h1>
    <template v-else-if="project"
      ><h1>{{ project.title }}</h1>
      <dl class="template-detail">
        <dt>学习类别</dt>
        <dd>{{ category?.name }}</dd>
        <dt>学习目标</dt>
        <dd>{{ project.goal || "未设置" }}</dd>
        <dt v-if="project.description">说明</dt>
        <dd>{{ project.description }}</dd>
      </dl></template
    >
  </section>
</template>
