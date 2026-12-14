<script setup lang="ts">
import TaskTree from "./TaskTree.vue";
import { ref, shallowRef, watch } from "vue";
import type {
  LearningProject,
  LearningCategory,
} from "@learnflow/shared-types";
import { entityIdSchema } from "@learnflow/schemas";
import { openWorkspace } from "./workspace";
import { statusLabels } from "./project-view";
import { useRouter } from "vue-router";
const router = useRouter();
const props = defineProps<{ id: string }>();
const created = ref(false);
const project = shallowRef<LearningProject>(),
  category = shallowRef<LearningCategory>();
const state = ref("loading");
let sequence = 0;
async function load() {
  const request = ++sequence;
  created.value = history.state?.createdProject === props.id;
  if (created.value)
    history.replaceState({ ...history.state, createdProject: null }, "");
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
  <button
    class="text-button"
    @click="
      router.options.history.state.back === '/projects'
        ? router.back()
        : router.push('/projects')
    "
  >
    返回项目
  </button>
  <section class="panel section-panel">
    <p v-if="state === 'loading'" role="status">正在读取项目…</p>
    <p v-else-if="state === 'error'" role="alert">
      读取失败。<button class="secondary" @click="load">重试</button>
    </p>
    <h1 v-else-if="state === 'missing'">项目已移除或不存在</h1>
    <template v-else-if="project"
      ><h1>{{ project.title }}</h1>
      <p v-if="created" class="notice" role="status">
        项目已建好，已保存到本机。
      </p>
      <dl class="template-detail">
        <dt>学习类别</dt>
        <dd>{{ category?.name }}</dd>
        <dt>项目状态</dt>
        <dd>{{ statusLabels[project.status] }}</dd>
        <dt v-if="project.startDate">起始日期</dt>
        <dd v-if="project.startDate">{{ project.startDate }}</dd>
        <dt v-if="project.targetDate">目标日期</dt>
        <dd v-if="project.targetDate">{{ project.targetDate }}</dd>
        <dt v-if="project.tags.length">标签</dt>
        <dd v-if="project.tags.length">{{ project.tags.join("、") }}</dd>
        <dt>学习目标</dt>
        <dd>{{ project.goal || "未设置" }}</dd>
        <dt v-if="project.description">说明</dt>
        <dd>{{ project.description }}</dd>
      </dl></template
    >
  </section>
  <TaskTree
    v-if="state === 'ready' && project"
    :key="project.id"
    :project-id="project.id"
  />
</template>
