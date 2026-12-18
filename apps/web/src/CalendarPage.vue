<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { useRoute } from "vue-router";
import {
  addDays,
  businessDay,
  weekday,
  type AnalysisPeriod,
  type AnalysisService,
} from "@learnflow/core";
import { businessDateSchema } from "@learnflow/schemas";
import { openWorkspace } from "./workspace";
import { duration } from "./record-utils";
const route = useRoute();
const initial = businessDateSchema.safeParse(route.query.date);
const date = ref<string>(
  initial.success ? initial.data : businessDay(new Date().toISOString()),
);
const period = ref<AnalysisPeriod>("month");
const data = shallowRef<Awaited<ReturnType<AnalysisService["read"]>>>();
const loadedPeriod = ref<AnalysisPeriod>();
const error = ref(""),
  loading = ref(false);
const labels = { day: "日", week: "周", month: "月" };
const project =
  typeof route.query.project === "string" ? route.query.project : undefined;
const category =
  typeof route.query.category === "string" ? route.query.category : undefined;
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const selected = computed(() =>
  data.value?.days.find((d) => d.date === date.value),
);
let generation = 0;
async function load() {
  if (!date.value) return;
  const revision = ++generation;
  error.value = "";
  loading.value = true;
  try {
    const { analysis } = await openWorkspace();
    const value = await analysis.read(date.value, period.value, {
      project,
      category,
    });
    if (revision === generation) {
      data.value = value;
      loadedPeriod.value = period.value;
    }
  } catch {
    if (revision === generation) error.value = "读取学习日历失败，请重试。";
  } finally {
    if (revision === generation) loading.value = false;
  }
}
watch(
  [date, period],
  () => {
    if (
      !loading.value &&
      !error.value &&
      date.value &&
      data.value &&
      loadedPeriod.value === period.value &&
      data.value.start <= date.value &&
      date.value <= data.value.end
    )
      return;
    void load();
  },
  { immediate: true },
);
function navigate(direction: -1 | 1) {
  if (data.value)
    date.value =
      direction < 0
        ? addDays(data.value.start, -1)
        : addDays(data.value.end, 1);
}
</script>
<template>
  <div class="flow">
    <h1>学习日历</h1>
    <div class="actions" aria-label="日历视图">
      <button
        v-for="(label, key) in labels"
        :key="key"
        :aria-pressed="period === key"
        @click="period = key"
      >
        {{ label }}视图
      </button>
      <label>日期 <input v-model="date" type="date" /></label>
      <button :disabled="loading || !data" @click="navigate(-1)">
        上一{{ labels[period] }}
      </button>
      <button :disabled="loading || !data" @click="navigate(1)">
        下一{{ labels[period] }}
      </button>
    </div>
    <p v-if="error" role="alert">
      {{ error }} <button @click="load">重试</button>
    </p>
    <p v-if="loading" role="status">正在读取日历</p>
    <template v-if="data && !loading">
      <p v-if="project || category">
        {{ data.projectOptions.find((p) => p.id === project)?.title }}
        {{ data.categoryOptions.find((c) => c.id === category)?.name }}
      </p>
      <div
        v-if="period === 'month'"
        class="calendar-grid"
        aria-label="月历日期"
      >
        <span v-for="label in weekdays" :key="label">周{{ label }}</span>
        <span
          v-for="n in weekday(data.start) - 1"
          :key="'leading' + n"
          aria-hidden="true"
        ></span>
        <button
          v-for="d in data.days"
          :key="d.date"
          :aria-pressed="date === d.date"
          :aria-label="
            d.date +
            (d.actual ? ' 已学习' : d.plans.length ? ' 有安排' : ' 无学习')
          "
          @click="date = d.date"
        >
          <strong>{{ Number(d.date.slice(-2)) }}</strong>
          <small v-if="d.actual">已学</small
          ><small v-else-if="d.plans.length">计划</small>
          <small v-else-if="d.deadlines.length || d.milestones.length"
            >截止</small
          >
          <small v-else-if="d.scheduled.length">周期</small>
        </button>
      </div>
      <ul v-if="period === 'week'" class="action-list">
        <li v-for="d in data.days" :key="d.date">
          <button :aria-pressed="date === d.date" @click="date = d.date">
            {{ d.date }} · 实际 {{ duration(d.actual) }} · 计划
            {{ d.planned }} 分钟
          </button>
        </li>
      </ul>
      <section v-if="selected" class="panel flow">
        <h2>{{ selected.date }}</h2>
        <p>
          {{
            selected.actual
              ? "已学习"
              : selected.plans.length
                ? "已有计划"
                : "暂无学习记录"
          }}
          · 实际 {{ duration(selected.actual) }} · 计划
          {{ selected.planned }} 分钟
        </p>
        <RouterLink :to="{ path: '/', query: { planDate: selected.date } }"
          >打开该日计划</RouterLink
        >
        <h3>学习安排</h3>
        <ul v-if="selected.plans.length">
          <li v-for="p in selected.plans" :key="p.id">
            {{ p.title }} · {{ p.minutes }} 分钟 ·
            {{
              {
                PLANNED: "已安排",
                DONE: "已完成",
                MOVED: "改期",
                OVERDUE: "逾期",
                CANCELLED: "已取消",
              }[p.status]
            }}
          </li>
        </ul>
        <p v-else>没有计划项。</p>
        <h3>实际记录</h3>
        <ul v-if="selected.activities.length">
          <li v-for="a in selected.activities" :key="a.id">
            <RouterLink :to="{ path: '/records', query: { activity: a.id } }">{{
              a.content || a.name || "专注记录"
            }}</RouterLink>
            · {{ duration(a.seconds) }}
          </li>
        </ul>
        <p v-else>没有活动记录。</p>
        <ul>
          <li v-for="(t, i) in selected.completed" :key="t.id + i">
            {{ t.name }} · {{ t.reopened ? "完成后已重开" : "任务完成" }}
          </li>
          <li v-for="r in selected.scheduled" :key="r.id">
            <RouterLink :to="{ path: '/recurring', query: { task: r.id } }">{{
              r.title
            }}</RouterLink>
            · 周期 {{ r.actual }}/{{ r.target }} 次
          </li>
          <li v-for="g in selected.deadlines" :key="g.id">
            <RouterLink :to="{ name: 'goal', params: { id: g.id } }">{{
              g.name
            }}</RouterLink>
            · 目标截止
          </li>
          <li v-for="m in selected.milestones" :key="m.id">
            <RouterLink
              :to="{ name: 'project', params: { id: m.projectId } }"
              >{{ m.title }}</RouterLink
            >
            · 项目里程碑
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
