<script setup lang="ts">
import { ref, shallowRef, onMounted, onUnmounted, computed } from "vue";
import {
  Clock3,
  CircleCheck,
  Leaf,
  Folder,
  Play,
  PenLine,
  BookOpen,
} from "@lucide/vue";
import type { OverviewService } from "@learnflow/core";
import type { EntityId } from "@learnflow/shared-types";
import { openWorkspace } from "./workspace";
import { duration, problem, localDate } from "./record-utils";
import ProgressMeter from "./ProgressMeter.vue";
import RecordDialog from "./RecordDialog.vue";
import DailyPlan from "./DailyPlan.vue";
const model = shallowRef<Awaited<ReturnType<OverviewService["read"]>>>(),
  error = ref(""),
  feedback = ref(""),
  dialog = ref(false),
  project = ref<EntityId>();
const selected = computed(() =>
  model.value?.active.find((p) => p.id === project.value),
);
let generation = 0,
  interval: number;
async function load() {
  const ticket = ++generation;
  try {
    const data = await (await openWorkspace()).overview.read();
    if (ticket !== generation) return;
    model.value = data;
    error.value = "";
    if (!selected.value)
      project.value = data.next?.projectId ?? data.active[0]?.id;
  } catch (e) {
    error.value = problem(e);
  }
}
function saved() {
  dialog.value = false;
  feedback.value = "学习记录已保存到本机";
  void load();
}
onMounted(() => {
  void load();
  window.addEventListener("focus", load);
  interval = window.setInterval(() => {
    if (
      model.value &&
      (model.value.running || model.value.today !== localDate())
    )
      void load();
  }, 30000);
});
onUnmounted(() => {
  window.removeEventListener("focus", load);
  clearInterval(interval);
});
</script>
<template>
  <div class="flow dashboard">
    <header class="line spread">
      <h1>今日学习</h1>
      <div class="line quiet">
        {{ model?.today }}
        <RouterLink class="action-link" to="/categories">学习类别</RouterLink>
        <RouterLink class="action-link" to="/recurring">周期任务</RouterLink>
        <RouterLink class="action-link" to="/analysis">学习分析</RouterLink>
        <RouterLink class="action-link" to="/reviews">学习复盘</RouterLink>
      </div>
    </header>
    <p v-if="error" role="alert">
      {{ error }}<button class="secondary" @click="load">重试</button>
      <RouterLink to="/focus">打开专注</RouterLink>
    </p>
    <p v-else-if="!model">正在读取本机记录…</p>
    <template v-if="model">
      <section class="panel stats">
        <div
          class="line"
          v-for="item in [
            {
              icon: Clock3,
              label: '今日学习时长',
              value: duration(model.seconds),
            },
            {
              icon: CircleCheck,
              label: '完成任务数',
              value: model.completed + ' 项',
            },
            { icon: Leaf, label: '连续学习天数', value: model.streak + ' 天' },
            {
              icon: Folder,
              label: '进行中项目数',
              value: model.active.length + ' 个',
            },
          ]"
          :key="item.label"
        >
          <component class="stamp" :is="item.icon" aria-hidden="true" />
          <div>
            <small class="quiet">{{ item.label }}</small><strong>{{
              item.value
            }}</strong
            ><small
              v-if="
                item.icon === Leaf &&
                model.streak &&
                model.through !== model.today
              "
              >截至昨天</small
            >
          </div>
        </div>
      </section>
      <DailyPlan :date="model.today" @recorded="load" />
      <div class="duo">
        <section class="panel flow work">
          <div class="line spread">
            <h2>今日任务</h2>
            <div class="line">
              <button v-if="selected" class="secondary" @click="dialog = true">
                <PenLine :size="17" />快速记录
              </button>
              <RouterLink
                class="primary"
                :to="{
                  path: '/focus',
                  query: model.running
                    ? {}
                    : {
                        project: model.next?.projectId ?? project,
                        task: model.next?.id,
                      },
                }"
                ><Play :size="17" />{{
                  model.running ? "返回计时" : "开始学习"
                }}</RouterLink
              >
            </div>
          </div>
          <label v-if="model.active.length > 1"
            >记录到<select v-model="project">
              <option v-for="p in model.active" :value="p.id" :key="p.id">
                {{ p.title }}
              </option>
            </select></label
          >
          <p v-if="feedback" role="status">{{ feedback }}</p>
          <div class="calm" v-if="!model.tasks.length">
            <Leaf :size="30" />
            <p>今天没有到期任务</p>
            <RouterLink class="action-link" to="/projects"
              >{{
                model.active.length ? "从项目选任务" : "创建第一个项目"
              }}
              →</RouterLink
            >
          </div>
          <div v-for="t in model.tasks" :key="t.id" class="entry">
            <RouterLink
              class="action-link"
              :to="{
                path: '/projects/' + t.projectId,
                query: { page: 'route', task: t.id },
              }"
              >{{ t.title }}</RouterLink
            >
            <p class="quiet">
              {{ t.project }} ·
              {{
                t.done
                  ? "已完成"
                  : t.blocked
                    ? "等待前置"
                    : t.overdue
                      ? "已逾期"
                      : "今日到期"
              }}
            </p>
            <RouterLink
              v-if="t.executable"
              class="action-link"
              :to="{
                path: '/focus',
                query: { project: t.projectId, task: t.id },
              }"
              >开始专注</RouterLink
            >
          </div>
        </section>
        <section class="panel flow work">
          <div class="line spread">
            <h2>进行中的项目</h2>
            <RouterLink class="action-link" to="/projects"
              >全部项目 →</RouterLink
            >
          </div>
          <p v-if="!model.cards.length" class="quiet">
            创建或恢复项目后，在这里查看主指标。
          </p>
          <div v-for="p in model.cards" :key="p.id" class="entry">
            <RouterLink class="action-link" :to="'/projects/' + p.id"
              ><BookOpen :size="19" />{{ p.title }}</RouterLink
            >
            <ProgressMeter v-if="p.main" :item="p.main" /><RouterLink
              v-else
              class="quiet"
              :to="{ path: '/projects/' + p.id, query: { page: 'settings' } }"
              >设置主指标</RouterLink
            >
          </div>
        </section>
      </div>
      <section class="panel flow">
        <div class="line spread">
          <h2>本周学习趋势</h2>
          <strong>累计 {{ duration(model.total) }}</strong>
        </div>
        <div class="bars">
          <div v-for="(d, i) in model.week" :key="d.date">
            <span
              class="bar"
              aria-hidden="true"
              :style="{ height: (d.future ? 0 : d.height) + 'px' }"
            ></span>
            <small>{{ d.date.slice(5) }}</small>
            <p>周{{ "一二三四五六日"[i] }}</p>
            <template v-if="!d.future"
              ><strong>{{ duration(d.seconds) }}</strong>
              <p>{{ d.done }} 项</p></template
            ><small v-else>尚未到来</small>
          </div>
        </div>
        <p class="quiet">
          今日专注 {{ duration(model.focus) }} · 完整番茄
          {{ model.tomatoes }} 个
        </p>
      </section>
      <section class="panel flow">
        <div class="line spread">
          <h2>最近学习</h2>
          <RouterLink class="action-link" to="/records">查看记录 →</RouterLink>
        </div>
        <p v-if="!model.recent.length">还没有学习记录</p>
        <div class="entry line spread" v-for="a in model.recent" :key="a.id">
          <span>{{ a.content || a.title }}</span><small
            >{{ a.logDate }} · {{ duration(a.durationSeconds) }}</small
          >
        </div>
      </section>
      <RecordDialog
        v-if="dialog && selected"
        :project-id="selected.id"
        :title="selected.title"
        :task="
          model.next?.projectId === selected.id ? model.next.id : undefined
        "
        @close="dialog = false"
        @saved="saved"
      />
    </template>
  </div>
</template>
<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1.25rem;
}
.stats strong {
  display: block;
  font-size: clamp(1.2rem, 1.8vw, 1.75rem);
  font-weight: 600;
}
.stamp {
  width: 44px;
  height: 44px;
  padding: 10px;
  border-radius: 14px;
  background: var(--accentWash);
  color: var(--action);
}
.stats > div:nth-child(even) .stamp {
  color: var(--warning);
  background: var(--surfaceSubtle);
}
.work {
  align-content: start;
}
.calm {
  padding: 2rem;
  text-align: center;
  color: var(--action);
  background: var(--surfaceSubtle);
  border-radius: 14px;
}
a.primary {
  text-decoration: none;
}
@media (max-width: 1200px) {
  .stamp {
    display: none;
  }
}
@media (max-width: 760px) {
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .bars {
    grid-template-columns: 1fr;
  }
  .bars > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }
  .bars .bar {
    display: none;
  }
}
</style>
