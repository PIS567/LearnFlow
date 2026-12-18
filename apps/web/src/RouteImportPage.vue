<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import { maxPlanText, routeJsonSchema, sampleRoute } from "@learnflow/schemas";
import type { RouteImportService } from "@learnflow/core";
import type { EntityId, LearningCategory } from "@learnflow/shared-types";
import { newId, openWorkspace } from "./workspace";
const router = useRouter();
const raw = ref(""),
  edited = ref(""),
  source = ref(""),
  validated = ref("");
const goal = ref(""),
  experience = ref(""),
  schedule = ref(""),
  promptOpen = ref(false);
const id = shallowRef<EntityId>(),
  categoryId = shallowRef<EntityId>();
const categories = shallowRef<LearningCategory[]>([]);
const preview =
  shallowRef<Awaited<ReturnType<RouteImportService["preview"]>>>();
const error = ref(""),
  busy = ref(false),
  feedback = ref("");
const example = JSON.stringify(sampleRoute, null, 2);
const prompt = computed(() =>
  [
    "为 LearnFlow 生成学习路线。只输出 JSON，不要 Markdown 围栏。请按下面的 learning-plan-v1 示例设置字段。",
    "目标：" + (goal.value || "请补充目标"),
    "当前基础：" + (experience.value || "请补充基础"),
    "周期和可用时间：" + (schedule.value || "请补充周期与每周时间"),
    "用唯一的 ASCII key 标识节点。parent 指向父节点 key，最多五层。dependencies 中 requires 先于 task。量化指标各用自己的单位，targetValue 用十进制字符串，最多一个主指标。",
    example,
  ].join("\n"),
);
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  feedback.value = "";
  try {
    await action();
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    error.value =
      !message || message === "conflict"
        ? "操作失败，请重新检查预览后重试。"
        : message;
  } finally {
    busy.value = false;
  }
}
async function loadCategories() {
  try {
    const { categories: service } = await openWorkspace();
    categories.value = await service.list();
    categoryId.value = categories.value[0]?.id;
  } catch {
    error.value = "无法读取学习类别，请重试。";
  }
}
onMounted(() => void loadCategories());
function check(first: boolean) {
  return run(async () => {
    const { routeImport } = await openWorkspace();
    const input = first ? raw.value : edited.value;
    const result = await routeImport.preview(
      first ? input : source.value,
      input,
    );
    if (first) {
      source.value = input;
      id.value = newId();
    }
    const canonical = JSON.stringify(result.plan, null, 2);
    edited.value = validated.value = canonical;
    preview.value = result;
  });
}
function submit() {
  const key = id.value,
    category = categoryId.value;
  if (
    !key ||
    !category ||
    edited.value !== validated.value ||
    preview.value?.duplicateId
  )
    return;
  return run(async () => {
    const { routeImport } = await openWorkspace();
    const project = await routeImport.confirm(
      key,
      category,
      source.value,
      edited.value,
    );
    await router.push({
      name: "project",
      params: { id: project.id },
      query: { page: "route" },
    });
  });
}
function fileSelected(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0];
  input.value = "";
  if (!file) return;
  return run(async () => {
    if (file.size > maxPlanText * 4) throw Error("路线文件过大");
    raw.value = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    if (raw.value.length > maxPlanText) {
      raw.value = "";
      throw Error("路线 JSON 最长 200,000 字符");
    }
  });
}
function copy() {
  return run(async () => {
    await navigator.clipboard.writeText(prompt.value);
    feedback.value = "提示词已复制";
  });
}
function schemaDownload() {
  return run(async () => {
    const text = JSON.stringify(routeJsonSchema(), null, 2);
    const url = URL.createObjectURL(
      new Blob([text], { type: "application/schema+json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "learning-plan-v1.schema.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
}
</script>
<template>
  <div class="flow">
    <header>
      <RouterLink to="/projects">返回项目</RouterLink>
      <h1>导入学习路线</h1>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="!categories.length && error" @click="loadCategories">
      重新读取类别
    </button>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <section class="panel flow">
      <h2>为外部 AI 准备提示词</h2>
      <p>按需填写目标、基础和每周可用时间，复制后自行交给外部工具。</p>
      <button @click="promptOpen = !promptOpen" :aria-expanded="promptOpen">
        {{ promptOpen ? "收起提示词" : "填写提示词" }}
      </button>
      <div v-if="promptOpen" class="form-fields">
        <label>学习目标<input v-model="goal" maxlength="500" /></label>
        <label>当前基础<input v-model="experience" maxlength="500" /></label>
        <label
          >学习周期和每周时间<input v-model="schedule" maxlength="500"
        /></label>
        <label
          >学习路线提示词<textarea :value="prompt" rows="8" readonly />
        </label>
        <button :disabled="busy" @click="copy">复制提示词</button>
      </div>
      <div class="actions">
        <button :disabled="busy" @click="schemaDownload">
          下载 JSON Schema
        </button>
        <button :disabled="busy || !!preview" @click="raw = example">
          载入示例
        </button>
      </div>
    </section>
    <section v-if="!preview" class="panel flow">
      <h2>选择路线</h2>
      <form class="form-fields" @submit.prevent="check(true)">
        <label
          >选择 JSON 文件<input
            type="file"
            accept=".json,application/json"
            :disabled="busy"
            @change="fileSelected"
        /></label>
        <label
          >粘贴学习路线 JSON<textarea
            v-model="raw"
            :maxlength="maxPlanText"
            rows="10"
            required
          />
        </label>
        <button class="primary" :disabled="busy">验证并预览</button>
      </form>
    </section>
    <section v-else class="panel flow">
      <h2>导入预览</h2>
      <p>
        {{ preview.plan.project.title }} ·
        {{ preview.plan.tasks.length }} 个节点 ·
        {{ preview.plan.metrics.length }} 个指标 ·
        {{ preview.plan.dependencies.length }} 条前置
      </p>
      <ul>
        <li v-for="t in preview.plan.tasks" :key="t.key">
          {{ t.parent ? "↳ " : "" }}{{ t.title }}
          <small>{{
            t.kind === "STAGE"
              ? "阶段"
              : t.kind === "MILESTONE"
                ? "里程碑"
                : "任务"
          }}</small>
          <span v-if="t.parent">
            · 属于
            {{
              preview.plan.tasks.find((p) => p.key === t.parent)?.title
            }}</span
          >
        </li>
      </ul>
      <ul>
        <li v-for="m in preview.plan.metrics" :key="m.name">
          {{ m.name }} · {{ m.unit }}{{ m.isPrimary ? " · 主指标" : "" }}
        </li>
      </ul>
      <ul>
        <li
          v-for="d in preview.plan.dependencies"
          :key="d.requires + '/' + d.task"
        >
          {{ preview.plan.tasks.find((p) => p.key === d.requires)?.title }} →
          {{ preview.plan.tasks.find((p) => p.key === d.task)?.title }}
        </li>
      </ul>
      <p v-if="preview.duplicateId" role="status">
        此路线已导入。<RouterLink
          v-if="preview.existing"
          :to="{ name: 'project', params: { id: preview.duplicateId } }"
          >查看已有项目</RouterLink
        >
        <span v-else>关联项目已删除。</span>
      </p>
      <form class="form-fields" @submit.prevent="check(false)">
        <label
          >修订路线 JSON<textarea
            v-model="edited"
            rows="10"
            :maxlength="maxPlanText"
          />
        </label>
        <button :disabled="busy || edited === validated">重新验证修订</button>
      </form>
      <form class="form-fields" @submit.prevent="submit">
        <label
          >学习类别<select v-model="categoryId" required>
            <option v-for="c in categories" :key="c.id" :value="c.id">
              {{ c.name }}
            </option>
          </select></label
        >
        <div class="actions">
          <button
            class="primary"
            :disabled="
              busy ||
              edited !== validated ||
              !!preview.duplicateId ||
              !categoryId
            "
          >
            确认导入路线
          </button>
          <button
            type="button"
            :disabled="busy"
            @click="
              preview = undefined;
              error = '';
            "
          >
            取消预览
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
