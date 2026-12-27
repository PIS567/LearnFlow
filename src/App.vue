<script setup lang="ts">
import { ref } from "vue";
import { useRoute } from "vue-router";
import {
  Database,
  House,
  Library,
  Palette,
  PanelLeft,
  Timer,
} from "@lucide/vue";
import BackupDialog from "./components/BackupDialog.vue";
import ThemeDialog from "./components/ThemeDialog.vue";

const route = useRoute();
const nav = [
  { path: "/", name: "首页", icon: House },
  { path: "/projects", name: "项目", icon: Library },
  { path: "/focus", name: "专注", icon: Timer },
];

const showBackup = ref(false);
const showTheme = ref(false);
const compact = ref(true);
</script>

<template>
  <a class="skip" href="#workspace">跳到主要内容</a>
  <nav class="shell-nav" :class="{ compact }" aria-label="主导航">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-name">LearnFlow</span>
    </div>
    <button
      class="tablet-toggle"
      :aria-expanded="!compact"
      aria-label="展开或收起导航"
      @click="compact = !compact"
    >
      <PanelLeft :size="20" aria-hidden="true" />
    </button>
    <RouterLink
      v-for="item in nav"
      :key="item.path"
      :to="item.path"
      :aria-label="item.name"
      :class="{
        current:
          route.path === item.path ||
          (item.path === '/projects' && route.name === 'project'),
      }"
    >
      <component :is="item.icon" :size="20" aria-hidden="true" />
      <span class="nav-text">{{ item.name }}</span>
    </RouterLink>
    <button class="appearance" aria-label="外观设置" @click="showTheme = true">
      <Palette :size="20" aria-hidden="true" />
      <span class="nav-text">外观</span>
    </button>
    <button aria-label="数据备份" @click="showBackup = true">
      <Database :size="20" aria-hidden="true" />
      <span class="nav-text">数据</span>
    </button>
  </nav>

  <div class="shell-body">
    <main id="workspace" class="container" tabindex="-1">
      <RouterView />
    </main>
  </div>

  <BackupDialog v-if="showBackup" @close="showBackup = false" />
  <ThemeDialog v-if="showTheme" @close="showTheme = false" />
</template>

<style>
body.zen-active .shell-nav {
  display: none;
}
body.zen-active .shell-body {
  margin-left: 0;
  padding-bottom: 1rem;
}
</style>
