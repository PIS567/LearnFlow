<script setup lang="ts">
const model = defineModel<{
  result: string;
  mastery: number | null;
  questions: string;
  next: string;
}>({ required: true });
</script>
<template>
  <label>学习成果<textarea v-model="model.result" rows="2" /></label>
  <label
    >掌握程度<select v-model="model.mastery">
      <option :value="null">未评价</option>
      <option v-for="i in 5" :key="i" :value="i">{{ i }} / 5</option>
    </select></label
  >
  <label>遇到的问题<textarea v-model="model.questions" rows="2" /></label>
  <label>下一步计划<input v-model="model.next" /></label>
</template>
