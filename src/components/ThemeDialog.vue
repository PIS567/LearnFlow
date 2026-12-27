<script setup lang="ts">
import GlassModal from "./GlassModal.vue";
import {
  appearances,
  preference,
  saveTheme,
  themeMessage,
  themes,
} from "../theme";

defineEmits<{ close: [] }>();

const labels = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
};
</script>

<template>
  <GlassModal title="外观设置" @close="$emit('close')">
    <fieldset>
      <legend>皮肤</legend>
      <label v-for="skin in themes.values()" :key="skin.id" class="choice">
        <input
          type="radio"
          name="skin"
          :checked="preference.skin === skin.id"
          @change="saveTheme({ ...preference, skin: skin.id })"
        />
        {{ skin.label }}
      </label>
    </fieldset>
    <fieldset>
      <legend>明暗模式</legend>
      <label v-for="mode in appearances" :key="mode" class="choice">
        <input
          type="radio"
          name="appearance"
          :checked="preference.appearance === mode"
          @change="saveTheme({ ...preference, appearance: mode })"
        />
        {{ labels[mode] }}
      </label>
    </fieldset>
    <p v-if="themeMessage" role="status" class="notice">{{ themeMessage }}</p>
  </GlassModal>
</template>
