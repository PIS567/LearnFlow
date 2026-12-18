<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import {
  businessDay,
  type AnalysisPeriod,
  type AnalysisService,
} from "@learnflow/core";
import { openWorkspace } from "./workspace";
import { duration } from "./record-utils";
const date = ref<string>(businessDay(new Date().toISOString()));
const period = ref<AnalysisPeriod>("week");
const project = ref(""),
  category = ref("");
const data = shallowRef<Awaited<ReturnType<AnalysisService["read"]>>>();
const error = ref(""),
  loading = ref(false);
const peak = computed(() =>
  Math.max(1, ...(data.value?.days.map((d) => d.actual) ?? [])),
);
let ticket = 0;
async function load() {
  if (!date.value) return;
  const revision = ++ticket;
  loading.value = true;
  error.value = "";
  try {
    const { analysis } = await openWorkspace();
    const result = await analysis.read(date.value, period.value, {
      project: project.value,
      category: category.value,
    });
    if (revision === ticket) data.value = result;
  } catch {
    if (revision === ticket) error.value = "读取统计失败，请重试。";
  } finally {
    if (revision === ticket) loading.value = false;
  }
}
watch([date, period, project, category], () => void load(), {
  immediate: true,
});
</script>
<template>
  <div class="flow">
    <h1>学习分析</h1>
    <div class="actions">
      <label>统计日期 <input v-model="date" type="date" /></label>
      <label
        >统计周期
        <select v-model="period">
          <option value="day">日</option>
          <option value="week">周</option>
          <option value="month">月</option>
        </select></label
      >
      <label
        >项目
        <select v-model="project">
          <option value="">所有项目</option>
          <option v-for="p in data?.projectOptions" :key="p.id" :value="p.id">
            {{ p.title }}
          </option>
        </select></label
      >
      <label
        >类别
        <select v-model="category">
          <option value="">所有类别</option>
          <option v-for="c in data?.categoryOptions" :key="c.id" :value="c.id">
            {{ c.name }}
          </option>
        </select></label
      >
    </div>
    <p v-if="error" role="alert">
      {{ error }} <button @click="load">重试</button>
    </p>
    <p v-if="loading" role="status">正在计算学习统计</p>
    <template v-if="data && !loading">
      <p>
        {{ data.start }} 至 {{ data.end }} ·
        <RouterLink to="/reviews">撰写复盘</RouterLink>
      </p>
      <section class="panel flow">
        <h2>学习投入</h2>
        <p>
          总学习时间 {{ duration(data.total) }} · 平均每日
          {{ duration(data.average) }}
        </p>
        <ul class="action-list trend-list">
          <li v-for="d in data.days" :key="d.date">
            <RouterLink
              :to="{
                path: '/calendar',
                query: {
                  date: d.date,
                  project: project || undefined,
                  category: category || undefined,
                },
              }"
              >{{ d.date }} · {{ duration(d.actual) }}</RouterLink
            >
            <span class="trend-track" aria-hidden="true"
              ><span :style="{ width: (d.actual / peak) * 100 + '%' }"></span
            ></span>
          </li>
        </ul>
        <details v-if="data.byProject.length">
          <summary>按项目与类别分布</summary>
          <ul>
            <li v-for="item in data.byProject" :key="item.id ?? 'free'">
              {{ item.name }} · {{ duration(item.seconds) }}
            </li>
          </ul>
          <ul>
            <li v-for="item in data.byCategory" :key="item.id">
              {{ item.name }} · {{ duration(item.seconds) }}
            </li>
          </ul>
        </details>
      </section>
      <section class="panel flow">
        <h2>学习产出</h2>
        <p>
          完成任务 {{ data.taskCount }} 项 · 周期执行
          {{ data.recurringCount }} 次
        </p>
        <p v-if="!data.outputs.some((m) => m.source.length)">
          该范围内没有指标记录。
        </p>
        <details
          v-for="m in data.outputs.filter((m) => m.source.length)"
          :key="m.metric.id"
        >
          <summary>
            {{ m.project }} · {{ m.metric.name }} · {{ m.actual }}
            {{ m.metric.unit }}
          </summary>
          <ul>
            <li v-for="e in m.source" :key="e.id">
              {{ new Date(e.occurredAt).toLocaleString() }} · {{ e.value }}
              {{ m.metric.unit }} ·
              {{ e.note || (e.operation === "ADD" ? "增量" : "测量值") }}
            </li>
          </ul>
          <RouterLink
            :to="{
              name: 'project',
              params: { id: m.metric.projectId },
              query: { page: 'analysis' },
            }"
            >查看项目指标</RouterLink
          >
        </details>
      </section>
      <div class="duo">
        <section class="panel flow">
          <h2>学习习惯</h2>
          <p>
            活跃 {{ data.active }} 天 · 最长连续 {{ data.longest }} 天 ·
            截至区间最后一天连续 {{ data.streak }} 天
          </p>
        </section>
        <section class="panel flow">
          <h2>计划执行</h2>
          <p>
            预计 {{ data.planned }} 分钟 · 实际 {{ duration(data.total) }} ·
            预算 {{ data.budgeted === null ? "不限" : data.budgeted + " 分钟" }}
          </p>
          <p>
            完成 {{ data.done }}/{{ data.tracked }} 项 ·
            {{ data.rate === null ? "暂无完成率" : data.rate + "%" }} · 延期
            {{ data.delayed }} 项
          </p>
        </section>
      </div>
      <section class="panel flow">
        <h2>学习质量</h2>
        <p v-if="!data.quality.length">该范围内没有自评或学习日志。</p>
        <ul>
          <li v-for="log in data.quality" :key="log.id">
            {{ log.logDate }} ·
            <RouterLink
              :to="{ path: '/records', query: { date: log.logDate } }"
              >{{ log.content || "学习日志" }}</RouterLink
            >
            <span v-if="log.mastery"> · 自评 {{ log.mastery }}/5</span>
            <p v-if="log.learnedContent">收获 {{ log.learnedContent }}</p>
            <p v-if="log.blockers">问题 {{ log.blockers }}</p>
          </li>
        </ul>
      </section>
      <section class="panel flow">
        <h2>目标达成</h2>
        <p>
          本期标记完成 {{ data.goalCompleted }} 个 · 当前目标完成率
          {{ data.goalRate === null ? "暂无" : data.goalRate + "%" }}
        </p>
        <details v-for="g in data.goals" :key="g.id">
          <summary>
            {{ g.name }} ·
            {{
              g.progress.percent === null
                ? g.progress.reason
                : g.progress.percent + "%"
            }}
          </summary>
          <RouterLink :to="{ name: 'goal', params: { id: g.id } }"
            >打开目标详情</RouterLink
          >
          <ul>
            <li v-for="entry in g.history" :key="entry.id">
              {{ new Date(entry.createdAt).toLocaleDateString() }} ·
              {{ entry.action }} ·
              {{ entry.percent === null ? "待核算" : entry.percent + "%" }}
            </li>
          </ul>
          <ul>
            <li v-for="p in g.projects" :key="p.id">
              {{ p.title }} · {{ p.progress?.actual ?? "暂无" }}
              {{ p.progress?.metric.unit }}
            </li>
          </ul>
        </details>
      </section>
    </template>
  </div>
</template>
