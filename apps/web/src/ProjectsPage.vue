<script setup lang="ts">
import { onMounted, shallowRef, ref } from "vue";
import { openWorkspace } from "./workspace";
import type { LearningProject } from "@learnflow/shared-types";
const projects = shallowRef<LearningProject[]>();
const error = ref(false);
async function load() {
  error.value = false;
  try {
    projects.value = await (await openWorkspace()).projects.list();
  } catch {
    error.value = true;
  }
}
onMounted(load);
</script>
<template>
  <h1>学习项目</h1>
  <div class="panel section-panel">
    <p v-if="error" role="alert">
      项目读取失败。<button class="secondary" @click="load">重试</button>
    </p>
    <p v-else-if="!projects" role="status">正在读取项目…</p>
    <p v-else-if="!projects.length">还没有学习项目</p>
    <ul v-else>
      <li v-for="p in projects" :key="p.id">
        <RouterLink :to="'/projects/' + p.id">{{ p.title }}</RouterLink>
      </li>
    </ul>
  </div>
</template>
