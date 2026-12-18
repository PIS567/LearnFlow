<script setup lang="ts">
import { ref, shallowRef } from "vue";
import type { TaskService, TaskView } from "@learnflow/core";
import type { Batch } from "@learnflow/schemas";
import type { EntityId } from "@learnflow/shared-types";
import { newId } from "./workspace";
import { problem } from "./record-utils";
import GlassModal from "./GlassModal.vue";
const props = defineProps<{ tree: TaskView; service: TaskService }>();
const emit = defineEmits<{ close: []; saved: [TaskView] }>();
const text = ref(""),
  pre = ref<EntityId>(),
  after = ref<EntityId>(),
  unlink = ref<EntityId[]>([]),
  moves = ref<EntityId[]>([]),
  parent = ref<EntityId | null>(null);
const plan = shallowRef<Awaited<ReturnType<TaskService["preview"]>>>(),
  busy = ref(false),
  error = ref("");
async function submit() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    if (plan.value) {
      emit("saved", await plan.value.confirm());
      return;
    }
    const create: NonNullable<Batch["create"]> = [],
      path: EntityId[] = [];
    for (const line of text.value.split("\n")) {
      if (!line.trim()) continue;
      const depth = line.match(/^>*/)?.[0].length ?? 0;
      if (depth > path.length)
        throw Error("第 " + (create.length + 1) + " 行跳过了父层级");
      const id = newId();
      create.push({
        id,
        parentId: depth ? path[depth - 1] : null,
        fields: { title: line.slice(depth).trim() },
      });
      path.length = depth;
      path.push(id);
    }
    if (!!pre.value !== !!after.value) throw Error("请选择前置和后续任务");
    const link =
      pre.value && after.value
        ? [{ id: newId(), nodeId: after.value, prerequisiteNodeId: pre.value }]
        : [];
    if (
      !create.length &&
      !moves.value.length &&
      !link.length &&
      !unlink.value.length
    )
      throw Error("请先输入变更");
    plan.value = await props.service.preview(props.tree.snapshot, {
      id: newId(),
      type: "batch",
      create,
      moves: moves.value.map((id) => ({ id, parentId: parent.value })),
      link,
      unlink: unlink.value,
    });
  } catch (e) {
    error.value = problem(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <GlassModal title="批量建树与前置依赖" :busy="busy" @close="emit('close')">
    <form class="flow" @submit.prevent="submit">
      <template v-if="!plan">
        <label
          >每行一个任务，行首每个 &gt; 表示深入一层<textarea
            v-model="text"
            rows="4"
            placeholder="阅读入门&#10;>第一章&#10;>>整理笔记"
          />
        </label>
        <template v-if="tree.rows.length">
          <label
            >前置任务<select v-model="pre">
              <option :value="undefined">无</option>
              <option v-for="r in tree.rows" :key="r.id" :value="r.id">
                {{ r.title }}
              </option>
            </select></label
          >
          <label
            >后续任务<select v-model="after">
              <option :value="undefined">无</option>
              <option v-for="r in tree.rows" :key="r.id" :value="r.id">
                {{ r.title }}
              </option>
            </select></label
          >
          <template v-for="r in tree.rows" :key="r.id"
            ><label
              v-for="edge in r.prerequisites"
              :key="edge.id"
              class="choice"
              ><input v-model="unlink" type="checkbox" :value="edge.id" />解除
              {{
                tree.rows.find((t) => t.id === edge.prerequisiteNodeId)
                  ?.title ?? "隐藏任务"
              }}
              → {{ r.title }}</label
            ></template
          >
          <details>
            <summary>批量移动</summary>
            <label v-for="r in tree.rows" :key="r.id" class="choice"
              ><input v-model="moves" type="checkbox" :value="r.id" />{{
                r.title
              }}</label
            >
            <label
              >移动到<select v-model="parent">
                <option :value="null">根层</option>
                <option v-for="r in tree.rows" :key="r.id" :value="r.id">
                  {{ r.title }}
                </option>
              </select></label
            >
          </details>
        </template></template
      >
      <template v-else
        ><h3>预览 · {{ plan.proposed.rows.length }} 项任务</h3>
        <p v-for="r in plan.proposed.rows" :key="r.id">
          第 {{ r.depth }} 层 · {{ r.title }} ·
          {{ r.prerequisites.length }} 项前置
        </p>
        <button type="button" class="secondary" @click="plan = undefined">
          返回修改
        </button></template
      >
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="busy">
        {{ plan ? "确认变更" : "预览变更" }}
      </button>
    </form></GlassModal
  >
</template>
