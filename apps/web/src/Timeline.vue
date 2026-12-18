<script setup lang="ts">
import { ref, shallowRef, computed, watch } from "vue";
import { useRoute } from "vue-router";
import type { Activity, Journal, Review } from "@learnflow/schemas";
import type { LearningService } from "@learnflow/core";
import type { EntityId } from "@learnflow/shared-types";
import JournalEditor from "./JournalEditor.vue";
import { openWorkspace } from "./workspace";
import { duration, problem } from "./record-utils";
const props = defineProps<{
  projectId?: EntityId;
  revision?: number;
  readOnly?: boolean;
}>();
const entries = shallowRef<Awaited<ReturnType<LearningService["list"]>>>([]),
  logs = shallowRef<Journal[]>([]),
  reviews = shallowRef<Review[]>([]);
const names = shallowRef(new Map<string, string>()),
  date = ref(""),
  keyword = ref(""),
  issue = ref(""),
  editor = shallowRef<{ log?: Journal; activity?: Activity }>();
const route = useRoute();
const activity = ref("");
watch(
  () => [route.query.date, route.query.activity],
  ([day, id]) => {
    if (props.projectId) return;
    if (typeof day === "string") date.value = day;
    activity.value = typeof id === "string" ? id : "";
  },
  { immediate: true },
);
import GlassModal from "./GlassModal.vue";
import { newId } from "./workspace";
import type { TaskRow } from "@learnflow/core";
const split = shallowRef<(typeof entries.value)[number]>(),
  tasks = shallowRef<TaskRow[]>([]),
  seconds = ref<Record<string, number>>({}),
  selected = ref<EntityId[]>([]),
  busy = ref(false),
  warning = ref("");
async function distribute(a: (typeof entries.value)[number]) {
  if (!a.projectId) return;
  try {
    tasks.value = (await (await openWorkspace()).tasks.read(a.projectId)).rows;
    seconds.value = Object.fromEntries(
      a.allocations.map((x) => [x.taskId, x.allocatedDurationSeconds]),
    );
    selected.value = a.allocations.map((x) => x.taskId);
    if (selected.value.some((id) => !tasks.value.some((t) => t.id === id)))
      throw Error("请先恢复已隐藏的关联任务");
    warning.value = "";
    split.value = a;
  } catch (e) {
    issue.value = problem(e);
  }
}
async function submit() {
  const a = split.value;
  if (!a || busy.value) return;
  busy.value = true;
  try {
    await (
      await openWorkspace()
    ).learning.split(
      a.id,
      a.version,
      selected.value.map((taskId) => ({
        id: newId(),
        taskId,
        allocatedDurationSeconds: seconds.value[taskId] ?? 0,
      })),
    );
    split.value = undefined;
    notice.value = "分配已保存到本机";
    emit("changed");
    await load();
  } catch (e) {
    warning.value = problem(e);
  } finally {
    busy.value = false;
  }
}
const emit = defineEmits<{ changed: [] }>();
const notice = ref("");
const list = computed(() => {
  const days = new Map(entries.value.map((a) => [a.id, a.logDate]));
  const grouped = new Map<string, Journal[]>();
  const independent = logs.value.filter((log) => {
    const id = log.activityId;
    if (!id || days.get(id) !== log.logDate) return true;
    const group = grouped.get(id) ?? [];
    group.push(log);
    grouped.set(id, group);
    return false;
  });
  const data = [
    ...entries.value.map((a) => ({
      id: a.id,
      day: a.logDate,
      time: a.createdAt,
      a,
      notes: grouped.get(a.id) ?? [],
      review: undefined,
      body: a.content,
    })),
    ...independent.map((log) => ({
      id: log.id,
      day: log.logDate,
      time: log.createdAt,
      notes: [log],
      a: undefined,
      review: undefined,
      body: log.content,
    })),
    ...reviews.value.map((review) => ({
      id: review.id,
      day: localDay(review.completedAt),
      time: review.completedAt,
      review,
      a: undefined,
      notes: [],
      body: review.result,
    })),
  ];
  return data
    .filter(
      (r) =>
        (!activity.value || r.id === activity.value) &&
        (!date.value || r.day === date.value) &&
        [
          r.body,
          r.a?.memo,
          ...r.notes.flatMap((n) => [
            n.content,
            n.learnedContent,
            n.blockers,
            n.nextStep,
          ]),
        ].some((text) => text?.includes(keyword.value.trim())),
    )
    .sort((a, b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
});
import { businessDay as localDay } from "@learnflow/core";
async function load() {
  issue.value = "";
  try {
    const ws = await openWorkspace(),
      p = props.projectId;
    const [items, notes, projects] = await Promise.all([
      ws.learning.list(p),
      ws.journal.list(p),
      ws.projects.list("all"),
    ]);
    const map = new Map<string, string>();
    for (const project of projects) {
      map.set(project.id, project.title);
      if (!p || p === project.id)
        for (const r of (await ws.tasks.read(project.id)).rows)
          map.set(r.id, r.title);
    }
    names.value = map;
    entries.value = items;
    logs.value = notes.logs;
    reviews.value = notes.reviews;
  } catch (e) {
    issue.value = problem(e);
  }
}
watch(() => [props.projectId, props.revision], load, { immediate: true });
function done() {
  editor.value = undefined;
  notice.value = "日志变更已保存到本机";
  emit("changed");
  void load();
}
</script>
<template>
  <section class="flow timeline">
    <div class="line spread">
      <h2 v-if="projectId">活动与日志</h2>
      <h1 v-else>学习记录</h1>
      <button v-if="!readOnly" class="secondary" @click="editor = {}">
        {{ projectId ? "写项目日志" : "写独立日志" }}
      </button>
    </div>
    <div class="duo">
      <label>按日期筛选<input v-model="date" type="date" /></label
      ><label>搜索记录<input v-model="keyword" type="search" /></label>
    </div>
    <button v-if="activity" @click="activity = ''">查看所有学习记录</button>
    <p v-if="issue" role="alert">
      {{ issue }}<button class="secondary" @click="load">重试</button>
    </p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="!list.length">暂无符合条件的记录</p>
    <div v-for="r in list" :key="r.id" class="route-node flow">
      <div class="line">
        <strong>{{ r.day }}</strong><span class="pill">{{
          r.a
            ? r.a.source === "TIMER"
              ? "专注"
              : "手填"
            : r.notes.length
              ? "日志"
              : "任务总结"
        }}</span>
        <small>{{
          names.get(
            r.a?.projectId ??
              r.notes[0]?.projectId ??
              r.review?.projectId ??
              "",
          )
        }}</small>
      </div>
      <template v-if="r.a"
        ><p>{{ r.body }}</p>
        <div>{{ duration(r.a.durationSeconds) }} · {{ r.a.memo }}</div>
        <small v-for="part in r.a.allocations" :key="part.id"
          >{{ names.get(part.taskId) ?? "历史任务" }} ·
          {{ duration(part.allocatedDurationSeconds) }}</small
        >
        <button
          class="text-button"
          v-if="!readOnly && r.a.projectId"
          @click="distribute(r.a)"
        >
          调整任务分配
        </button>
        <button
          v-if="!readOnly && !logs.some((l) => l.activityId === r.id)"
          class="text-button"
          @click="editor = { activity: r.a }"
        >
          补充完整记录
        </button></template
      >
      <template v-for="log in r.notes" :key="log.id">
        <small v-if="!r.a && log.activityId"
          >关联活动 ·
          {{ entries.find((a) => a.id === log.activityId)?.content }}</small
        >
        <p v-if="log.content !== r.a?.content">{{ log.content }}</p>
        <p>成果 {{ log.learnedContent || "未填写" }}</p>
        <span>掌握程度 {{ log.mastery ?? "未评价" }}</span>
        <p>问题 {{ log.blockers || "无" }}</p>
        <p>下一步 {{ log.nextStep || "未填写" }}</p>
        <button v-if="!readOnly" class="text-button" @click="editor = { log }">
          编辑日志
        </button>
      </template>
      <template v-if="r.review"
        ><p>
          {{ names.get(r.review.taskId) ?? "历史任务" }} · 第
          {{ r.review.round }} 轮
        </p>
        <strong>{{ r.body }}</strong></template
      >
      <template v-if="r.review"
        ><span>掌握程度 {{ r.review?.mastery ?? "未评价" }}</span>
        <p>问题 {{ r.review?.openQuestions || "无" }}</p>
        <p>下一步 {{ r.review?.nextStep || "未填写" }}</p></template
      >
    </div>
    <GlassModal
      v-if="split"
      title="分配学习时间"
      :busy="busy"
      @close="split = undefined"
    >
      <form class="flow" @submit.prevent="submit">
        <p>可分配 {{ split.durationSeconds }} 秒，剩余时间归项目</p>
        <div v-for="t in tasks" :key="t.id">
          <label class="choice"
            ><input v-model="selected" :value="t.id" type="checkbox" />{{
              t.title
            }}</label
          ><label v-if="selected.includes(t.id)"
            >分配秒数<input
              v-model="seconds[t.id]"
              type="number"
              min="0"
              required
          /></label>
        </div>
        <p role="alert" v-if="warning">{{ warning }}</p>
        <button class="primary" :disabled="busy">保存分配</button>
      </form></GlassModal
    >
    <JournalEditor
      v-if="editor"
      v-bind="editor"
      :project-id="projectId"
      @close="editor = undefined"
      @saved="done"
    />
  </section>
</template>
