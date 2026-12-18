<script setup lang="ts">
import {
  ref,
  shallowRef,
  onMounted,
  onBeforeUnmount,
  computed,
  watch,
} from "vue";
import { useRoute } from "vue-router";
import { clock, instant, type TaskRow } from "@learnflow/core";
import type { Session, Metric } from "@learnflow/schemas";
import type { EntityId, LearningProject } from "@learnflow/shared-types";
import { openWorkspace, newId } from "./workspace";
import { duration, problem } from "./record-utils";
const route = useRoute();
const session = shallowRef<Session>(),
  projects = shallowRef<LearningProject[]>([]),
  tasks = shallowRef<TaskRow[]>([]),
  metrics = shallowRef<Metric[]>([]);
const project = ref<EntityId | null>(null),
  task = ref<EntityId | null>(null),
  mode = ref<Session["timerMode"]>("POMODORO"),
  minutes = ref(25),
  rest = ref(5),
  busy = ref(false),
  ready = ref(false),
  immersive = ref(false),
  error = ref(""),
  now = ref(instant(Date.now())),
  confirmed = ref("");
const content = ref(""),
  metric = ref(""),
  value = ref(""),
  feedback = ref(false),
  notice = ref(""),
  preferenceWarning = ref(""),
  active = computed(() => session.value && !session.value.endedAt);
let ws: Awaited<ReturnType<typeof openWorkspace>>,
  interval: number,
  startId = newId(),
  eventId = newId();
const state = computed(() =>
  session.value ? clock(session.value, now.value) : undefined,
);
const selected = computed(() =>
  projects.value.find((p) => p.id === project.value),
);
const chosen = computed(() => tasks.value.find((t) => t.id === task.value));
const goal = computed(() => metrics.value.find((m) => m.id === metric.value));
const time = computed(() => {
  const n = active.value
    ? state.value!.display
    : (session.value?.durationSeconds ??
      (mode.value === "STOPWATCH" ? 0 : minutes.value * 60));
  const pad = (v: number) => String(v).padStart(2, "0");
  return (
    (n >= 3600 ? pad(Math.floor(n / 3600)) + ":" : "") +
    pad(Math.floor(n / 60) % 60) +
    ":" +
    pad(n % 60)
  );
});
async function pick(p: EntityId | null, t: EntityId | null = null) {
  project.value = p;
  task.value = null;
  tasks.value = [];
  metrics.value = [];
  metric.value = "";
  if (!p) return;
  try {
    const [tree, config] = await Promise.all([
      ws.tasks.read(p),
      ws.metrics.read(p),
    ]);
    if (p !== project.value) return;
    tasks.value = tree.rows;
    task.value = t;
    metrics.value = config.items.filter((m) => m.inputMode === "MANUAL");
    metric.value =
      (metrics.value.find((m) => m.isPrimary) ?? metrics.value[0])?.id ?? "";
  } catch (e) {
    error.value = problem(e);
  }
}
async function run(fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = problem(e);
  } finally {
    busy.value = false;
  }
}
function load() {
  return run(async () => {
    ws = await openWorkspace();
    const [list, last] = await Promise.all([
      ws.projects.list(),
      ws.timer.current(),
    ]);
    projects.value = list;
    const from = list.find((p) => p.id === route.query.project);
    if (
      last &&
      (!last.endedAt ||
        (!from && Date.now() - Date.parse(last.updatedAt) < 86400000))
    ) {
      session.value = last;
      mode.value = last.timerMode;
      if (last.phase === "FOCUS" && last.plannedSeconds)
        minutes.value = last.plannedSeconds / 60;
      try {
        const saved = JSON.parse(
          localStorage.getItem("learnflow.break.v1") ?? "null",
        );
        if (
          saved?.id === last.id &&
          Number.isInteger(saved.minutes) &&
          saved.minutes > 0 &&
          saved.minutes <= 1440
        )
          rest.value = saved.minutes;
      } catch {
        rest.value = 5;
      }
      await pick(last.projectId, last.nodeId);
      if (last.endedAt && last.phase === "FOCUS") {
        const activity = (await ws.learning.list()).find(
          (a) => a.sourceSessionId === last.id,
        );
        feedback.value =
          !!activity && !activity.eventId && activity.content === "专注学习";
      }
    } else {
      session.value = undefined;
      await pick(from?.id ?? null);
      task.value =
        tasks.value.find((t) => t.id === route.query.task)?.id ?? null;
    }
    ready.value = true;
  });
}
function start(phase: Session["phase"]) {
  return run(async () => {
    const timerMode = phase === "BREAK" ? "POMODORO" : mode.value;
    const plannedSeconds =
      phase === "BREAK"
        ? rest.value * 60
        : timerMode === "STOPWATCH"
          ? null
          : minutes.value * 60;
    session.value = await ws.timer.start({
      id: startId,
      projectId: phase === "BREAK" ? null : project.value,
      nodeId: phase === "BREAK" ? null : task.value,
      timerMode,
      phase,
      plannedSeconds,
    });
    preferenceWarning.value = "";
    if (phase === "FOCUS" && timerMode === "POMODORO") {
      try {
        localStorage.setItem(
          "learnflow.break.v1",
          JSON.stringify({ id: startId, minutes: rest.value }),
        );
      } catch {
        preferenceWarning.value = "休息预设仅在此页生效。";
      }
    }
    startId = newId();
    eventId = newId();
    notice.value = content.value = value.value = "";
    feedback.value = false;
    now.value = instant(Date.now());
  });
}
function act(kind: "pause" | "resume" | "finish" | "interrupt" | "recover") {
  return run(async () => {
    const s = session.value!;
    session.value = await ws.timer.act(
      s.id,
      kind,
      s.version,
      confirmed.value ? instant(Date.parse(confirmed.value)) : undefined,
    );
    now.value = instant(Date.now());
    if (session.value.endedAt) {
      immersive.value = false;
      feedback.value = session.value.phase === "FOCUS";
      confirmed.value = "";
    }
  });
}
function tick() {
  now.value = instant(Date.now());
  if (active.value && state.value?.due && !busy.value && !error.value)
    void act("recover");
}
function submit() {
  return run(async () => {
    const s = session.value!,
      m = goal.value;
    if (!content.value.trim() && !value.value.trim())
      throw Error("请填写成果或选择跳过");
    await ws.learning.feedback(
      s.id,
      content.value,
      m && value.value
        ? {
            id: eventId,
            metricId: m.id,
            sourceKey: null,
            note: null,
            nodeId: s.nodeId,
            value: value.value,
            operation: m.aggregation === "SUM" ? "ADD" : "SET",
            occurredAt: s.endedAt!,
          }
        : undefined,
      m?.version,
    );
    feedback.value = false;
    notice.value = "反馈已保存到本机";
  });
}
watch(immersive, (v) => document.body.classList.toggle("immersive", v));
function syncActive() {
  if (!active.value || busy.value) return;
  void load();
}
onMounted(async () => {
  window.addEventListener("focus", syncActive);
  interval = window.setInterval(tick, 500);
  await load();
  tick();
});
onBeforeUnmount(() => {
  window.removeEventListener("focus", syncActive);
  clearInterval(interval);
  document.body.classList.remove("immersive");
});
</script>
<template>
  <div class="flow">
    <div class="line spread">
      <h1>专注学习</h1>
      <button v-if="active" class="secondary" @click="immersive = !immersive">
        {{ immersive ? "退出专注模式" : "专注模式" }}
      </button>
    </div>
    <p role="status" v-if="preferenceWarning">{{ preferenceWarning }}</p>
    <div v-if="error" role="alert">
      {{ error }} <button class="secondary" @click="load">重新读取</button>
    </div>
    <div
      v-if="ready"
      class="timer-layout"
      :class="{ single: immersive || session }"
    >
      <form v-if="!session" class="panel flow" @submit.prevent="start('FOCUS')">
        <label
          >关联项目<select v-model="project" @change="pick(project)">
            <option :value="null">自由专注</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">
              {{ p.title }}
            </option>
          </select></label
        >
        <label v-if="project"
          >学习任务<select v-model="task">
            <option :value="null">仅关联项目</option>
            <option
              v-for="t in tasks"
              :key="t.id"
              :value="t.id"
              :disabled="!!t.blocked.length"
            >
              {{ t.title }}{{ t.blocked.length ? " · 等待前置" : "" }}
            </option>
          </select></label
        >
        <label
          >计时方式<select v-model="mode">
            <option value="POMODORO">番茄钟</option>
            <option value="COUNTDOWN">倒计时</option>
            <option value="STOPWATCH">正计时</option>
          </select></label
        >
        <div v-if="mode === 'POMODORO'" class="line">
          <button
            type="button"
            class="secondary"
            @click="
              minutes = 25;
              rest = 5;
            "
          >
            25 + 5</button
          ><button
            type="button"
            class="secondary"
            @click="
              minutes = 50;
              rest = 10;
            "
          >
            50 + 10
          </button>
        </div>
        <label v-if="mode !== 'STOPWATCH'"
          >专注分钟<input
            v-model="minutes"
            type="number"
            min="1"
            max="1440"
            required
        /></label>
        <label v-if="mode === 'POMODORO'"
          >休息分钟<input
            v-model="rest"
            type="number"
            min="1"
            max="1440"
            required
        /></label>
        <button class="primary" :disabled="busy">开始计时</button>
      </form>
      <section class="panel flow dial">
        <p class="quiet">
          {{
            session?.phase === "BREAK"
              ? "独立休息"
              : (selected?.title ?? "自由专注")
          }}
          {{ session?.phase !== "BREAK" ? chosen?.title : "" }}
        </p>
        <div role="status">
          <strong>{{
            session?.endedAt
              ? session.status === "COMPLETED"
                ? "本轮完成"
                : "已提前结束"
              : session?.status === "PAUSED"
                ? "已暂停"
                : active
                  ? session?.phase === "BREAK"
                    ? "休息中"
                    : "专注中"
                  : "准备开始"
          }}</strong>
        </div>
        <div class="digits">{{ time }}</div>
        <template v-if="session && active">
          <label v-if="state?.anomaly"
            >设备时钟异常，请核对结束时刻<input
              v-model="confirmed"
              type="datetime-local"
              required
          /></label>
          <div class="line controls">
            <button
              v-if="!state?.anomaly"
              class="secondary"
              :disabled="busy"
              @click="act(session.status === 'RUNNING' ? 'pause' : 'resume')"
            >
              {{ session.status === "RUNNING" ? "暂停" : "继续" }}
            </button>
            <button
              class="primary"
              :disabled="busy || (state?.anomaly && !confirmed)"
              @click="act('finish')"
            >
              结束并保存
            </button>
            <button
              v-if="!state?.anomaly"
              class="secondary"
              :disabled="busy"
              @click="act('interrupt')"
            >
              打断
            </button>
          </div>
        </template>
        <template v-else-if="session"
          ><p>
            {{ session.phase === "BREAK" ? "休息" : "有效专注" }}
            {{ duration(session.durationSeconds) }} · 已保存到本机
          </p>
          <p v-if="notice" role="status">{{ notice }}</p>
          <RouterLink
            v-if="
              session.phase === 'FOCUS' && chosen?.executionMode === 'RECURRING'
            "
            :to="{ path: '/recurring', query: { task: chosen.id } }"
            >将本次学习计入周期任务</RouterLink
          >
          <form v-if="feedback" class="flow" @submit.prevent="submit">
            <label
              >本次学习成果（可跳过）<textarea
                v-model="content"
                :placeholder="chosen?.title ?? selected?.goal ?? '记下本次收获'"
              />
            </label>
            <template v-if="goal"
              ><label
                >成果指标<select v-model="metric" @change="value = ''">
                  <option v-for="m in metrics" :key="m.id" :value="m.id">
                    {{ m.name }}
                  </option>
                </select></label
              >
              <label
                >{{ goal.aggregation === "SUM" ? "本次增加" : "本次测得" }}（{{
                  goal.unit
                }}）<input v-model="value" inputmode="decimal" /></label
            ></template>
            <div class="line controls">
              <button
                type="button"
                class="secondary"
                :disabled="busy"
                @click="feedback = false"
              >
                跳过</button
              ><button class="primary" :disabled="busy">保存反馈</button>
            </div>
          </form>
          <div v-else class="line controls">
            <button
              v-if="
                session.phase === 'FOCUS' && session.timerMode === 'POMODORO'
              "
              class="primary"
              :disabled="busy"
              @click="start('BREAK')"
            >
              开始 {{ rest }} 分钟休息</button
            ><button
              class="secondary"
              :disabled="busy"
              @click="session = undefined"
            >
              新一轮
            </button>
            <RouterLink
              v-if="project"
              class="action-link"
              :to="{ path: '/projects/' + project, query: { page: 'records' } }"
              >查看学习记录</RouterLink
            >
          </div></template
        >
      </section>
    </div>
  </div>
</template>
<style>
.timer-layout {
  display: grid;
  grid-template-columns: minmax(16rem, 2fr) minmax(20rem, 3fr);
  gap: 1rem;
}
.timer-layout.single {
  grid-template-columns: 1fr;
  max-width: 42rem;
  width: 100%;
  margin: auto;
}
.dial {
  text-align: center;
  align-content: center;
  justify-items: center;
}
.dial form {
  width: 100%;
  text-align: left;
}
.digits {
  color: var(--action);
  font-size: clamp(2.4rem, 7vw, 5rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.controls {
  justify-content: center;
}
.immersive .shell-nav {
  display: none;
}
.immersive .shell-body {
  margin: 0;
}
@media (max-width: 960px) {
  .timer-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .dial {
    grid-row: 1;
  }
}
</style>
