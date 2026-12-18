<script setup lang="ts">
import { databaseNotice, reloadWorkspace } from "./workspace";
import { ref } from "vue";
import { useRoute } from "vue-router";
import {
  Database,
  House,
  NotebookPen,
  Library,
  Timer,
  Target,
  Palette,
  PanelLeft,
} from "@lucide/vue";
import BackupDialog from "./BackupDialog.vue";
import ThemeDialog from "./ThemeDialog.vue";
const route = useRoute();
const nav = [
  { path: "/", name: "首页", icon: House },
  { path: "/goals", name: "目标", icon: Target },
  { path: "/projects", name: "项目", icon: Library },
  { path: "/focus", name: "专注", icon: Timer },
  { path: "/records", name: "记录", icon: NotebookPen },
];
const backup = ref(false);
const settings = ref(false),
  compact = ref(true);
</script>
<template>
  <a class="skip" href="#workspace">跳到主要内容</a>
  <nav class="shell-nav" :class="{ compact }" aria-label="主导航">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"></span
      ><span class="brand-name">LearnFlow</span>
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
          (item.path === '/goals' && route.name === 'goal') ||
          (item.path === '/projects' && route.name === 'project'),
      }"
      :aria-current="
        (item.path === '/projects' && route.name === 'project') ||
        (item.path === '/goals' && route.name === 'goal')
          ? 'location'
          : undefined
      "
      ><component :is="item.icon" :size="20" aria-hidden="true" /><span
        class="nav-text"
        >{{ item.name }}</span
      ></RouterLink
    >
    <button class="appearance" aria-label="外观设置" @click="settings = true">
      <Palette :size="20" aria-hidden="true" /><span class="nav-text"
        >外观</span
      >
    </button>
    <button aria-label="数据管理" @click="backup = true">
      <Database :size="20" aria-hidden="true" /><span class="nav-text"
        >数据</span
      >
    </button>
  </nav>
  <div class="shell-body">
    <main id="workspace" class="container" tabindex="-1">
      <div v-if="databaseNotice" role="alert">
        {{ databaseNotice }} <button @click="reloadWorkspace">刷新重试</button>
      </div>
      <RouterView v-slot="{ Component }"
        ><KeepAlive include="ProjectsPage"
          ><component :is="Component" /></KeepAlive
      ></RouterView>
    </main>
  </div>
  <BackupDialog v-if="backup" @close="backup = false" />
  <ThemeDialog v-if="settings" @close="settings = false" />
</template>
