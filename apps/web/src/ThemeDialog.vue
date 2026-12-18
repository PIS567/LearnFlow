<script setup lang="ts">
import GlassModal from "./GlassModal.vue";
import { themes, appearances } from "@learnflow/theme-engine";
import { preference, saveTheme, themeMessage, readTheme } from "./theme";
defineEmits<{ close: [] }>();
const labels = { system: "跟随系统", light: "浅色", dark: "深色" };
</script>
<template>
  <GlassModal title="外观设置" @close="$emit('close')"
    ><fieldset>
      <legend>皮肤</legend>
      <label v-for="skin in themes.values()" :key="skin.id" class="choice"
        ><input
          type="radio"
          name="skin"
          :checked="preference.skin === skin.id"
          @change="saveTheme({ ...preference, skin: skin.id })"
        />{{ skin.label }}</label
      >
    </fieldset>
    <fieldset>
      <legend>明暗模式</legend>
      <label v-for="mode in appearances" :key="mode" class="choice"
        ><input
          type="radio"
          name="appearance"
          :checked="preference.appearance === mode"
          @change="saveTheme({ ...preference, appearance: mode })"
        />{{ labels[mode] }}</label
      >
    </fieldset>
    <button
      class="secondary"
      @click="saveTheme({ skin: 'nature-organic', appearance: 'dark' })"
    >
      Nature Organic Dark
    </button>
    <button
      v-if="themeMessage.includes('不可用')"
      class="secondary"
      @click="readTheme"
    >
      重新读取外观
    </button>
    <p v-if="themeMessage" role="status">{{ themeMessage }}</p>
    <button
      v-if="themeMessage.includes('失败')"
      class="secondary"
      @click="saveTheme(preference)"
    >
      重试
    </button></GlassModal
  >
</template>
