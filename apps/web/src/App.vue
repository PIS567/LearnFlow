<script setup lang="ts">
import HomePage from "./HomePage.vue";
</script>

<template>
  <a class="skip" href="#workspace">跳到主要内容</a>
  <header class="masthead">
    <div class="container masthead-inner">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"></span>
        LearnFlow
      </div>
      <span class="workspace-label">私人学习空间</span>
    </div>
  </header>
  <main id="workspace" class="container" tabindex="-1">
    <HomePage />
  </main>
</template>
