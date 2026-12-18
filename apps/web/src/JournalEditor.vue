<script setup lang="ts">
import { ref } from "vue";
import type { Activity, Journal } from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import type { TaskRow } from "@learnflow/core";
import { newId, openWorkspace } from "./workspace";
import { localDate, problem } from "./record-utils";
import GlassModal from "./GlassModal.vue";
import ReflectionFields from "./ReflectionFields.vue";
const props = defineProps<{
  activity?: Activity;
  log?: Journal;
  projectId?: EntityId;
  task?: TaskRow;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();
const { log, task, activity } = props;
const id = log?.id ?? newId(),
  day = ref(log?.logDate ?? activity?.logDate ?? localDate()),
  content = ref(log?.content ?? activity?.content ?? "");
const detail = ref({
  result: log?.learnedContent ?? "",
  mastery: log?.mastery ?? null,
  questions: log?.blockers ?? "",
  next: log?.nextStep ?? "",
});
const busy = ref(false),
  error = ref(""),
  removing = ref(false);
async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { journal } = await openWorkspace();
    const { result, mastery, questions, next } = detail.value;
    if (removing.value && log) await journal.remove(log.id, log.version);
    else if (task && task.completedAt) {
      if (!result.trim()) throw Error("请填写最终学习成果");
      await journal.review(task.projectId, task.id, task.completedAt, {
        id,
        result,
        mastery,
        openQuestions: questions,
        nextStep: next,
      });
    } else
      await journal.save({
        id,
        projectId:
          log?.projectId ?? activity?.projectId ?? props.projectId ?? null,
        activityId: log ? log.activityId : activity?.id,
        version: log?.version,
        logDate: day.value,
        content: content.value,
        learnedContent: result,
        mastery,
        blockers: questions,
        nextStep: next,
      });
    emit("saved");
  } catch (e) {
    error.value = problem(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <GlassModal
    :title="
      task
        ? '任务最终总结'
        : activity
          ? '补充完整记录'
          : log
            ? '编辑日志'
            : '写学习日志'
    "
    :busy="busy"
    @close="emit('close')"
  >
    <form class="flow" @submit.prevent="save">
      <p v-if="removing">删除这篇日志？原始学习活动与时长将保留。</p>
      <template v-else>
        <p v-if="task">
          {{ task.title }} · 第 {{ task.history.length }} 次完成
        </p>
        <template v-else
          ><label>日志日期<input type="date" v-model="day" required /></label
          ><label
            >学习内容<textarea rows="3" v-model="content" required /></label
        ></template>
        <ReflectionFields v-model="detail" />
        <button
          v-if="log"
          class="text-button"
          type="button"
          @click="removing = true"
        >
          删除日志
        </button>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="line spread">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="emit('close')"
        >
          取消</button
        ><button class="primary" :disabled="busy">
          {{ removing ? "确认删除" : task ? "保存总结" : "保存日志" }}
        </button>
      </div>
    </form></GlassModal
  >
</template>
