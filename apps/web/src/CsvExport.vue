<script setup lang="ts">
import { ref } from "vue";
import { csvCollections, type CsvCollection } from "@learnflow/core";
import { openWorkspace } from "./workspace";
const collection = ref<CsvCollection>("activities"),
  from = ref(""),
  until = ref("");
const busy = ref(false),
  error = ref("");
async function download() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { csv } = await openWorkspace();
    const result = await csv.download(
      collection.value,
      from.value,
      until.value,
    );
    const url = URL.createObjectURL(
      new Blob([result.text], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) {
    error.value =
      e instanceof Error && e.message === "结束日期早于开始日期"
        ? e.message
        : "CSV 导出失败，请重试。";
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <details class="section-panel">
    <summary>导出 CSV</summary>
    <form class="form-fields" @submit.prevent="download">
      <label
        >数据范围<select v-model="collection">
          <option
            v-for="(label, key) in csvCollections"
            :key="key"
            :value="key"
          >
            {{ label }}
          </option>
        </select></label
      >
      <label>起始日期<input v-model="from" type="date" /></label>
      <label
        >截止日期<input v-model="until" type="date" :min="from || undefined"
      /></label>
      <p>留空可导出所选类型的全部有效记录。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">下载 CSV</button>
    </form>
  </details>
</template>
