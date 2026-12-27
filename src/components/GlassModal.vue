<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId } from "vue";
import { X } from "@lucide/vue";

defineProps<{ title: string; busy?: boolean; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const titleId = useId();

onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => dialog.value?.close());
</script>

<template>
  <dialog
    ref="dialog"
    :class="{ 'dialog-wide': wide }"
    :aria-labelledby="titleId"
    @cancel="busy && $event.preventDefault()"
    @close="emit('close')"
  >
    <header class="dialog-head">
      <h2 :id="titleId">{{ title }}</h2>
      <button
        type="button"
        class="icon-button"
        :disabled="busy"
        aria-label="关闭"
        @click="dialog?.close()"
      >
        <X aria-hidden="true" :size="20" />
      </button>
    </header>
    <slot />
  </dialog>
</template>
