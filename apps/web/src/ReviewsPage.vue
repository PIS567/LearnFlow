<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import { useRoute } from "vue-router";
import {
  analysisRange,
  businessDay,
  type ReflectionService,
} from "@learnflow/core";
import {
  reflectionKinds,
  type Reflection,
  type ReflectionScope,
  type ReflectionText,
} from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import { newId, openWorkspace } from "./workspace";
import { duration } from "./record-utils";
import GlassModal from "./GlassModal.vue";
const route = useRoute(),
  today = businessDay(new Date().toISOString());
const labels = {
  day: "每日",
  week: "每周",
  month: "每月",
  project: "项目阶段",
  goal: "目标阶段",
};
const questions = {
  gains: "主要收获",
  issues: "遇到的问题",
  improvement: "需要改进",
  next: "下一阶段计划",
  thoughts: "个人感想",
};
const data = shallowRef<Awaited<ReturnType<ReflectionService["read"]>>>();
const kind = ref<ReflectionScope["kind"]>("week");
const date = ref<string>(today),
  end = ref<string>(today);
const projectId = ref<string | null>(null),
  goalId = ref<string | null>(null);
const edited = shallowRef<Reflection>(),
  id = shallowRef<EntityId>(),
  current = shallowRef<EntityId>();
const error = ref(""),
  busy = ref(false);
const blank: ReflectionText = {
  gains: "",
  issues: "",
  improvement: "",
  next: "",
  thoughts: "",
};
const draft = ref<ReflectionText>({ ...blank });
async function run(action?: (service: ReflectionService) => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { reflections } = await openWorkspace();
    await action?.(reflections);
    data.value = await reflections.read();
  } catch (e) {
    error.value =
      e instanceof Error &&
      e.message !== "conflict" &&
      !e.message.startsWith("[")
        ? e.message
        : "检查复盘日期或刷新版本后重试。";
  } finally {
    busy.value = false;
  }
}
function open(row?: Reflection) {
  edited.value = row;
  id.value = row?.id ?? newId();
  draft.value = { ...(row?.text ?? blank) };
  error.value = "";
  if (!row && typeof route.query.goal === "string") {
    kind.value = "goal";
    goalId.value = route.query.goal;
  } else if (!row && typeof route.query.project === "string") {
    kind.value = "project";
    projectId.value = route.query.project;
  }
}
onMounted(async () => {
  await run();
  if (route.query.goal || route.query.project) open();
});
function save() {
  const key = id.value;
  if (!key) return;
  return run(async (service) => {
    if (edited.value)
      await service.edit(key, edited.value.version, draft.value);
    else {
      const range =
        kind.value === "goal" || kind.value === "project"
          ? { start: date.value, end: end.value }
          : analysisRange(date.value, kind.value);
      await service.create(
        key,
        {
          kind: kind.value,
          ...range,
          goalId: kind.value === "goal" ? goalId.value : null,
          projectId: kind.value === "project" ? projectId.value : null,
        },
        draft.value,
      );
    }
    current.value = key;
    id.value = undefined;
  });
}
</script>
<template>
  <div class="flow">
    <h1>学习复盘</h1>
    <div class="actions">
      <button class="primary" :disabled="busy" @click="open()">新建复盘</button>
      <RouterLink to="/">调整每日计划</RouterLink>
    </div>
    <p v-if="error && !id" role="alert">
      {{ error }} <button @click="run()">重试</button>
    </p>
    <p v-if="data && !data.entries.length">
      还没有复盘。可从本周的学习记录开始。
    </p>
    <details
      v-for="r in data?.entries"
      :key="r.id"
      :open="current === r.id"
      class="panel"
    >
      <summary>
        {{ labels[r.kind] }}复盘 · {{ r.start }} 至 {{ r.end }}
        <span v-if="r.scopeName"> · {{ r.scopeName }}</span>
      </summary>
      <div class="flow">
        <h2>保存时的数据</h2>
        <p>
          {{ new Date(r.createdAt).toLocaleString() }} · 实际学习
          {{ duration(r.snapshot.seconds) }} · 完成任务
          {{ r.snapshot.taskCount }} · 周期执行 {{ r.snapshot.recurringCount }}
        </p>
        <p>
          计划 {{ r.snapshot.planned }} 分钟 · 完成 {{ r.snapshot.done }}/{{
            r.snapshot.tracked
          }}
          · 延期 {{ r.snapshot.delayed }}
        </p>
        <ul>
          <li v-for="p in r.snapshot.projects" :key="p.id">
            {{ p.name }} · {{ duration(p.seconds) }}
          </li>
        </ul>
        <ul>
          <li v-for="m in r.snapshot.metrics" :key="m.id">
            {{ m.name }} · {{ m.value }} {{ m.unit }}
          </li>
        </ul>
        <ul>
          <li v-for="g in r.snapshot.goals" :key="g.id">
            {{ g.name }} · {{ g.percent === null ? "待核算" : g.percent + "%" }}
          </li>
        </ul>
        <section
          v-for="(label, key) in questions"
          v-show="r.text[key]"
          :key="key"
        >
          <h3>{{ label }}</h3>
          <p>{{ r.text[key] }}</p>
        </section>
        <button :disabled="busy" @click="open(r)">编辑复盘文字</button>
      </div>
    </details>
  </div>
  <GlassModal
    v-if="id"
    :title="edited ? '编辑复盘文字' : '新建复盘'"
    :busy="busy"
    @close="
      id = undefined;
      error = '';
    "
  >
    <form class="form-fields" @submit.prevent="save">
      <template v-if="!edited">
        <label
          >复盘类型<select v-model="kind">
            <option v-for="k in reflectionKinds" :key="k" :value="k">
              {{ labels[k] }}
            </option>
          </select></label
        >
        <label
          >{{ kind === "project" || kind === "goal" ? "起始日期" : "所在日期"
          }}<input v-model="date" type="date" required
        /></label>
        <label v-if="kind === 'project' || kind === 'goal'"
          >结束日期<input v-model="end" type="date" :min="date" required
        /></label>
        <label v-if="kind === 'project'"
          >学习项目<select v-model="projectId" required>
            <option :value="null" disabled>请选择</option>
            <option v-for="p in data?.projects" :key="p.id" :value="p.id">
              {{ p.title }}
            </option>
          </select></label
        >
        <label v-if="kind === 'goal'"
          >学习目标<select v-model="goalId" required>
            <option :value="null" disabled>请选择</option>
            <option v-for="g in data?.goals" :key="g.id" :value="g.id">
              {{ g.name }}
            </option>
          </select></label
        >
      </template>
      <label v-for="(label, key) in questions" :key="key"
        >{{ label }}<textarea v-model="draft[key]" maxlength="10000" />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">保存复盘</button>
    </form>
  </GlassModal>
</template>
