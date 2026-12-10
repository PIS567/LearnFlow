<script setup lang="ts">
import CategoryLibrary from "./CategoryLibrary.vue";
import { HardDrive } from "@lucide/vue";
</script>

<template>
  <a class="skip" href="#workspace">跳到主要内容</a>
  <header class="masthead">
    <div class="container masthead-inner">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"></span>
        LearnFlow
      </div>
      <span class="workspace-label"
        ><HardDrive :size="16" aria-hidden="true" />私人学习空间</span
      >
    </div>
  </header>
  <main id="workspace" class="container" tabindex="-1">
    <CategoryLibrary />
  </main>
</template>
