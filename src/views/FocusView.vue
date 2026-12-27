<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useRoute } from "vue-router";
import { Coffee, Maximize2, Minimize2, Pause, Play, Square } from "@lucide/vue";
import { addFocusSession, addProgressLog, loadAllData } from "../db";
import { formatClock, formatDuration, formatRelativeTime } from "../domain";
import type { FocusMode, FocusSession, Project, Task } from "../types";

const TIMER_KEY = "learnflow.activeTimer.v1";

interface ActiveTimerState {
  status: "running" | "paused";
  phase: "focus" | "break";
  mode: FocusMode;
  plannedMinutes: number | null;
  projectId: string | null;
  taskId: string | null;
  startedAt: number;
  segmentStartAt: number;
  accumulatedMs: number;
}

const route = useRoute();
const projects = shallowRef<Project[]>([]);
const tasks = shallowRef<Task[]>([]);
const recentSessions = shallowRef<FocusSession[]>([]);

const selectedMode = ref<FocusMode>("POMODORO");
const focusMinutes = ref(25);
const breakMinutes = ref(5);
const selectedProjectId = ref<string>(
  typeof route.query.projectId === "string" ? route.query.projectId : "",
);
const selectedTaskId = ref<string>(
  typeof route.query.taskId === "string" ? route.query.taskId : "",
);

const timerState = ref<ActiveTimerState | null>(null);
const nowTick = ref(Date.now());
const zen = ref(false);
const notice = ref("");

// Post-focus quick log card
const savedSession = shallowRef<FocusSession | null>(null);
const postValue = ref<string | number>("");
const postNote = ref("");

let tickId: number | undefined;

const availableTasks = computed(() =>
  selectedProjectId.value
    ? tasks.value.filter(
        (t) => t.projectId === selectedProjectId.value && !t.done,
      )
    : [],
);

const projectMap = computed(
  () => new Map(projects.value.map((p) => [p.id, p])),
);

const boundProject = computed(() => {
  const pid = timerState.value?.projectId ?? selectedProjectId.value;
  return pid ? (projectMap.value.get(pid) ?? null) : null;
});

watch(selectedProjectId, () => {
  if (
    selectedTaskId.value &&
    !availableTasks.value.some((t) => t.id === selectedTaskId.value)
  ) {
    selectedTaskId.value = "";
  }
});

watch(zen, (active) => {
  document.body.classList.toggle("zen-active", active);
});

function persistTimer(state: ActiveTimerState | null) {
  try {
    if (state) {
      localStorage.setItem(TIMER_KEY, JSON.stringify(state));
    } else {
      localStorage.removeItem(TIMER_KEY);
    }
  } catch {
    // ignore storage quota failures for timer cache
  }
}

function restoreTimer() {
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as ActiveTimerState;
    if (parsed && (parsed.status === "running" || parsed.status === "paused")) {
      timerState.value = parsed;
      selectedMode.value = parsed.mode;
      selectedProjectId.value = parsed.projectId ?? "";
      selectedTaskId.value = parsed.taskId ?? "";
    }
  } catch {
    localStorage.removeItem(TIMER_KEY);
  }
}

async function refreshData() {
  const data = await loadAllData();
  projects.value = data.projects.filter((p) => p.status !== "ARCHIVED");
  tasks.value = data.tasks;
  recentSessions.value = data.focusSessions.slice(0, 10);
}

onMounted(async () => {
  await refreshData();
  restoreTimer();
  tickId = window.setInterval(() => {
    nowTick.value = Date.now();
    checkAutoFinish();
  }, 500);
});

onBeforeUnmount(() => {
  if (tickId !== undefined) clearInterval(tickId);
  document.body.classList.remove("zen-active");
});

const elapsedSeconds = computed(() => {
  const s = timerState.value;
  if (!s) return 0;
  const activeMs =
    s.status === "running"
      ? s.accumulatedMs + Math.max(0, nowTick.value - s.segmentStartAt)
      : s.accumulatedMs;
  return activeMs / 1000;
});

const targetSeconds = computed(() => {
  const s = timerState.value;
  if (!s) {
    return selectedMode.value === "STOPWATCH" ? null : focusMinutes.value * 60;
  }
  return s.plannedMinutes !== null ? s.plannedMinutes * 60 : null;
});

const displayClock = computed(() => {
  const target = targetSeconds.value;
  if (target === null) {
    return formatClock(elapsedSeconds.value);
  }
  return formatClock(Math.max(0, target - elapsedSeconds.value));
});

const ringCircumference = 2 * Math.PI * 108;
const ringOffset = computed(() => {
  const target = targetSeconds.value;
  if (target === null || target <= 0) {
    const mod = (elapsedSeconds.value % 60) / 60;
    return ringCircumference * (1 - mod);
  }
  const ratio = Math.min(1, Math.max(0, elapsedSeconds.value / target));
  return ringCircumference * (1 - ratio);
});

const phaseLabel = computed(() => {
  const s = timerState.value;
  if (!s) {
    if (selectedMode.value === "POMODORO") {
      return `番茄钟 · ${focusMinutes.value} 分钟专注 / ${breakMinutes.value} 分钟休息`;
    }
    if (selectedMode.value === "COUNTDOWN") {
      return `倒计时 · ${focusMinutes.value} 分钟`;
    }
    return "正计时 · 自由时长";
  }
  if (s.phase === "break") {
    return s.status === "paused"
      ? "休息已暂停（不计入专注时长）"
      : "休息中（不计入专注时长）";
  }
  return s.status === "paused" ? "专注已暂停" : "专注进行中";
});

function startFocus() {
  savedSession.value = null;
  notice.value = "";
  const now = Date.now();
  const next: ActiveTimerState = {
    status: "running",
    phase: "focus",
    mode: selectedMode.value,
    plannedMinutes:
      selectedMode.value === "STOPWATCH"
        ? null
        : Math.max(1, focusMinutes.value),
    projectId: selectedProjectId.value || null,
    taskId: selectedTaskId.value || null,
    startedAt: now,
    segmentStartAt: now,
    accumulatedMs: 0,
  };
  timerState.value = next;
  nowTick.value = now;
  persistTimer(next);
}

function startBreak() {
  const now = Date.now();
  const next: ActiveTimerState = {
    status: "running",
    phase: "break",
    mode: "COUNTDOWN",
    plannedMinutes: Math.max(1, breakMinutes.value),
    projectId: null,
    taskId: null,
    startedAt: now,
    segmentStartAt: now,
    accumulatedMs: 0,
  };
  timerState.value = next;
  nowTick.value = now;
  persistTimer(next);
}

function togglePause() {
  const s = timerState.value;
  if (!s) return;
  const now = Date.now();
  if (s.status === "running") {
    const next: ActiveTimerState = {
      ...s,
      status: "paused",
      accumulatedMs: s.accumulatedMs + Math.max(0, now - s.segmentStartAt),
    };
    timerState.value = next;
    persistTimer(next);
  } else {
    const next: ActiveTimerState = {
      ...s,
      status: "running",
      segmentStartAt: now,
    };
    timerState.value = next;
    nowTick.value = now;
    persistTimer(next);
  }
}

async function finishTimer(autoCompleted = false) {
  const s = timerState.value;
  if (!s) return;
  const now = Date.now();
  const totalMs =
    s.status === "running"
      ? s.accumulatedMs + Math.max(0, now - s.segmentStartAt)
      : s.accumulatedMs;
  const capMs =
    s.plannedMinutes !== null ? s.plannedMinutes * 60 * 1000 : Infinity;
  const effectiveSeconds = Math.max(
    1,
    Math.round(Math.min(totalMs, capMs) / 1000),
  );
  const wasBreak = s.phase === "break";

  timerState.value = null;
  persistTimer(null);
  zen.value = false;

  if (wasBreak) {
    notice.value = "休息结束，准备好开始下一轮了吗？";
    return;
  }

  const completed =
    autoCompleted ||
    s.mode === "STOPWATCH" ||
    (s.plannedMinutes !== null && effectiveSeconds >= s.plannedMinutes * 60);

  const session = await addFocusSession({
    projectId: s.projectId,
    taskId: s.taskId,
    mode: s.mode,
    plannedMinutes: s.plannedMinutes,
    durationSeconds: effectiveSeconds,
    completed,
    startedAt: s.startedAt,
    endedAt: now,
  });

  savedSession.value = session;
  postValue.value = "";
  postNote.value = "";
  notice.value = `已保存本次专注：${formatDuration(effectiveSeconds)}`;
  await refreshData();
}

function checkAutoFinish() {
  const s = timerState.value;
  if (!s || s.status !== "running" || s.plannedMinutes === null) return;
  const totalMs =
    s.accumulatedMs + Math.max(0, nowTick.value - s.segmentStartAt);
  if (totalMs >= s.plannedMinutes * 60 * 1000) {
    finishTimer(true);
  }
}

function applyPreset(focus: number, rest: number) {
  selectedMode.value = "POMODORO";
  focusMinutes.value = focus;
  breakMinutes.value = rest;
}

async function submitPostFocus() {
  const session = savedSession.value;
  if (!session || !session.projectId) return;
  const val = String(postValue.value ?? "").trim();
  const note = postNote.value.trim();
  if (!val && !note) {
    savedSession.value = null;
    return;
  }
  const num = val ? Number(val) : null;
  await addProgressLog(
    session.projectId,
    num !== null && Number.isFinite(num) ? num : null,
    note,
  );
  savedSession.value = null;
  notice.value = "已记录本次学习成果！";
  await refreshData();
}
</script>

<template>
  <section aria-labelledby="focus-title">
    <header v-if="!zen" class="page-head">
      <div>
        <h1 id="focus-title">专注计时</h1>
        <p>基于持久化时间戳计算，切后台或刷新页面不会丢失进度</p>
      </div>
    </header>

    <p v-if="notice" role="status" class="notice">{{ notice }}</p>

    <div class="focus-layout" :class="{ zen }">
      <div v-if="!zen" class="panel focus-config" style="padding: 1.35rem">
        <div class="mode-tabs" role="group" aria-label="计时模式">
          <button
            :class="{ active: selectedMode === 'POMODORO' }"
            :disabled="Boolean(timerState)"
            @click="selectedMode = 'POMODORO'"
          >
            番茄钟
          </button>
          <button
            :class="{ active: selectedMode === 'COUNTDOWN' }"
            :disabled="Boolean(timerState)"
            @click="selectedMode = 'COUNTDOWN'"
          >
            倒计时
          </button>
          <button
            :class="{ active: selectedMode === 'STOPWATCH' }"
            :disabled="Boolean(timerState)"
            @click="selectedMode = 'STOPWATCH'"
          >
            正计时
          </button>
        </div>

        <template v-if="selectedMode !== 'STOPWATCH'">
          <div class="preset-row">
            <button
              v-if="selectedMode === 'POMODORO'"
              :class="{ active: focusMinutes === 25 && breakMinutes === 5 }"
              :disabled="Boolean(timerState)"
              @click="applyPreset(25, 5)"
            >
              25 + 5
            </button>
            <button
              v-if="selectedMode === 'POMODORO'"
              :class="{ active: focusMinutes === 50 && breakMinutes === 10 }"
              :disabled="Boolean(timerState)"
              @click="applyPreset(50, 10)"
            >
              50 + 10
            </button>
            <button
              v-if="selectedMode === 'COUNTDOWN'"
              :class="{ active: focusMinutes === 15 }"
              :disabled="Boolean(timerState)"
              @click="focusMinutes = 15"
            >
              15 分钟
            </button>
            <button
              v-if="selectedMode === 'COUNTDOWN'"
              :class="{ active: focusMinutes === 30 }"
              :disabled="Boolean(timerState)"
              @click="focusMinutes = 30"
            >
              30 分钟
            </button>
          </div>

          <div class="form-pair">
            <label>
              专注时长（分）
              <input
                v-model.number="focusMinutes"
                type="number"
                min="1"
                max="180"
                :disabled="Boolean(timerState)"
              />
            </label>
            <label v-if="selectedMode === 'POMODORO'">
              休息时长（分）
              <input
                v-model.number="breakMinutes"
                type="number"
                min="1"
                max="60"
                :disabled="Boolean(timerState)"
              />
            </label>
          </div>
        </template>

        <label>
          关联项目（可选）
          <select v-model="selectedProjectId" :disabled="Boolean(timerState)">
            <option value="">自由专注（不关联项目）</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">
              {{ p.title }}
            </option>
          </select>
        </label>

        <label v-if="selectedProjectId && availableTasks.length">
          关联任务（可选）
          <select v-model="selectedTaskId" :disabled="Boolean(timerState)">
            <option value="">不指定具体任务</option>
            <option v-for="t in availableTasks" :key="t.id" :value="t.id">
              {{ t.title }}
            </option>
          </select>
        </label>
      </div>

      <div>
        <div class="panel timer-card">
          <div class="timer-ring">
            <svg viewBox="0 0 240 240" aria-hidden="true">
              <circle cx="120" cy="120" r="108" class="timer-ring-track" />
              <circle
                cx="120"
                cy="120"
                r="108"
                class="timer-ring-fill"
                :class="{ break: timerState?.phase === 'break' }"
                :stroke-dasharray="ringCircumference"
                :stroke-dashoffset="ringOffset"
              />
            </svg>
            <div>
              <div class="timer-display" data-testid="timer-display">
                {{ displayClock }}
              </div>
              <div class="timer-phase">{{ phaseLabel }}</div>
            </div>
          </div>

          <p v-if="boundProject" class="badge">
            {{ boundProject.title }}
          </p>

          <div class="timer-controls">
            <button v-if="!timerState" class="primary" @click="startFocus">
              <Play :size="17" aria-hidden="true" />开始专注
            </button>

            <template v-else>
              <button class="primary" @click="togglePause">
                <Pause
                  v-if="timerState.status === 'running'"
                  :size="17"
                  aria-hidden="true"
                />
                <Play v-else :size="17" aria-hidden="true" />
                {{ timerState.status === "running" ? "暂停" : "继续" }}
              </button>
              <button class="secondary" @click="finishTimer(false)">
                <Square :size="16" aria-hidden="true" />
                {{ timerState.phase === "break" ? "结束休息" : "结束并保存" }}
              </button>
            </template>

            <button v-if="timerState" class="secondary" @click="zen = !zen">
              <Minimize2 v-if="zen" :size="16" aria-hidden="true" />
              <Maximize2 v-else :size="16" aria-hidden="true" />
              {{ zen ? "退出沉浸" : "沉浸模式" }}
            </button>
          </div>
        </div>

        <!-- Lightweight, skippable post-focus card -->
        <div
          v-if="savedSession"
          class="panel post-focus-card"
          style="padding: 1.25rem"
        >
          <h3>
            本轮专注已保存（{{ formatDuration(savedSession.durationSeconds) }}）
          </h3>
          <p class="muted">
            <template
              v-if="
                savedSession.projectId && projectMap.has(savedSession.projectId)
              "
            >
              顺手记录一下进度或一句心得？也可以直接跳过或开始休息。
            </template>
            <template v-else>
              做得不错！可以休息一下，或继续下一轮专注。
            </template>
          </p>

          <form
            v-if="
              savedSession.projectId && projectMap.has(savedSession.projectId)
            "
            class="post-focus-form"
            @submit.prevent="submitPostFocus"
          >
            <input
              v-model="postValue"
              type="number"
              step="any"
              :placeholder="`${projectMap.get(savedSession.projectId)!.metricName}（${projectMap.get(savedSession.projectId)!.metricUnit}）`"
            />
            <input v-model="postNote" placeholder="一句心得（可选）" />
            <button type="submit" class="primary">记录成果</button>
          </form>

          <div class="card-foot-actions">
            <button
              v-if="savedSession.mode === 'POMODORO'"
              class="secondary"
              @click="
                savedSession = null;
                startBreak();
              "
            >
              <Coffee :size="16" aria-hidden="true" />
              开始 {{ breakMinutes }} 分钟休息
            </button>
            <button class="secondary" @click="savedSession = null">跳过</button>
          </div>
        </div>
      </div>
    </div>

    <section v-if="!zen" class="section-block">
      <div class="section-head">
        <h2>最近专注记录</h2>
      </div>
      <p v-if="recentSessions.length === 0" class="muted">
        还没有专注记录，点击上方「开始专注」计时吧。
      </p>
      <ul v-else class="activity-list">
        <li
          v-for="session in recentSessions"
          :key="session.id"
          class="activity-item"
        >
          <div class="activity-main">
            <strong>
              {{
                session.projectId && projectMap.has(session.projectId)
                  ? projectMap.get(session.projectId)!.title
                  : "自由专注"
              }}
            </strong>
            <span class="muted">
              {{ formatDuration(session.durationSeconds) }} ·
              {{
                session.mode === "POMODORO"
                  ? session.completed
                    ? "完整番茄"
                    : "提前结束"
                  : session.mode === "COUNTDOWN"
                    ? "倒计时"
                    : "正计时"
              }}
            </span>
          </div>
          <span class="activity-time">
            {{ formatRelativeTime(session.endedAt) }}
          </span>
        </li>
      </ul>
    </section>
  </section>
</template>
