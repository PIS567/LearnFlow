<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from "vue";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  GripVertical,
} from "@lucide/vue";
import type { EntityId } from "@learnflow/shared-types";
import type { TaskCommand, TaskInput } from "@learnflow/schemas";
import {
  TaskError,
  targetReached,
  type TaskView,
  type TaskRow,
  type TaskService,
} from "@learnflow/core";
import { StorageError } from "@learnflow/storage";
import GlassModal from "./GlassModal.vue";
import TaskEditor from "./TaskEditor.vue";
import { newId, openWorkspace } from "./workspace";
import JournalEditor from "./JournalEditor.vue";
const review = shallowRef<TaskRow>();
import BatchEditor from "./BatchEditor.vue";
const props = defineProps<{
  projectId: EntityId;
  current?: string;
  locateId?: string;
}>();
const emit = defineEmits<{ changed: [] }>();
const batch = ref(false);
function saved(result: TaskView) {
  tree.value = result;
  batch.value = false;
  notice.value = "变更已保存到本机";
  emit("changed");
}
async function locate(id: EntityId) {
  collapsed.value.clear();
  await nextTick();
  document.getElementById("task-" + id)?.focus();
}
const titles = {
  create: "添加任务",
  edit: "编辑任务",
  move: "移动任务",
  complete: "确认完成",
  confirmParent: "确认父任务",
  reopen: "重新开启",
  archive: "归档任务",
  delete: "删除任务",
};
const statuses = {
  TODO: "待办",
  IN_PROGRESS: "进行中",
  AWAITING_CONFIRMATION: "待确认",
  DONE: "已完成",
};
const kinds = { TASK: "任务", STAGE: "阶段", MILESTONE: "里程碑" };
const tree = shallowRef<TaskView>(),
  selected = shallowRef<TaskRow>(),
  action = ref<keyof typeof titles>();
const busy = ref(false),
  error = ref(""),
  notice = ref(""),
  conflict = ref(false);
const parent = ref<EntityId | null>(null),
  anchor = ref<EntityId | null>(null),
  dragging = ref<EntityId>();
const checked = ref<boolean[]>([]),
  value = ref<number | string>(""),
  previous = ref(false);
const collapsed = ref(new Set<EntityId>());
const addButton = ref<HTMLButtonElement>();
let service: TaskService, draftId: EntityId;
const rows = computed(() => tree.value?.rows ?? []);
const shown = computed(() => {
  const hidden = new Set<EntityId>();
  return rows.value.filter((row) => {
    if (
      row.parentId &&
      (hidden.has(row.parentId) || collapsed.value.has(row.parentId))
    ) {
      hidden.add(row.id);
      return false;
    }
    return true;
  });
});
const siblings = (row: TaskRow) =>
  rows.value.filter((t) => t.parentId === row.parentId);
const last = computed(() => selected.value?.history.at(-1)?.previous);
const items = computed(() => {
  const list = selected.value?.completionCriteria.items;
  return Array.isArray(list) ? list.map(String) : [];
});
const ready = computed(() => {
  const t = selected.value;
  if (t?.completionMode === "METRIC")
    return targetReached(t.completionCriteria.target, value.value);
  if (t?.completionMode === "CHECKLIST")
    return items.value.every((_, i) => checked.value[i]);
  return true;
});
function close() {
  action.value = undefined;
  if (!conflict.value) error.value = "";
}
async function load() {
  busy.value = true;
  error.value = notice.value = "";
  action.value = undefined;
  try {
    service = (await openWorkspace()).tasks;
    tree.value = await service.read(props.projectId);
    conflict.value = false;
  } catch {
    error.value = "读取失败，请重新加载。";
    tree.value = undefined;
  } finally {
    busy.value = false;
  }
}
onMounted(async () => {
  await load();
  const id = rows.value.find((r) => r.id === props.locateId)?.id;
  if (id) await locate(id);
});
function open(kind: keyof typeof titles, row?: TaskRow) {
  selected.value = row;
  if (kind === "create") draftId = newId();
  parent.value =
    kind === "create" ? (row?.id ?? null) : (row?.parentId ?? null);
  anchor.value = null;
  checked.value = [];
  previous.value = false;
  value.value = "";
  if (!conflict.value) error.value = "";
  action.value = kind;
}
async function apply(command: TaskCommand) {
  if (!tree.value || busy.value || conflict.value) return;
  busy.value = true;
  error.value = notice.value = "";
  try {
    const result = await service.apply(tree.value.snapshot, command);
    tree.value = result;
    emit("changed");
    close();
    const row = result.rows.find((t) => t.id === command.id);
    if (row) {
      let id = row.parentId;
      while (id) {
        collapsed.value.delete(id);
        id = result.rows.find((t) => t.id === id)?.parentId ?? null;
      }
    }
    notice.value = row
      ? row.title +
        " · " +
        statuses[row.status] +
        " · 第 " +
        row.depth +
        " 层，第 " +
        row.position +
        " 项，已保存到本机。"
      : "已隐藏，可在下方恢复。";
    await nextTick();
    (document.getElementById("task-" + command.id) ?? addButton.value)?.focus();
  } catch (e) {
    conflict.value = e instanceof StorageError && e.code === "conflict";
    error.value = conflict.value
      ? "项目或任务已在其他页面更改。请重新加载后再操作。"
      : e instanceof TaskError
        ? e.message
        : "保存失败，请检查本机空间后重试。";
  } finally {
    busy.value = false;
  }
}
function save(fields: TaskInput) {
  if (action.value === "edit" && selected.value)
    return apply({ type: "edit", id: selected.value.id, fields });
  return apply({ type: "create", id: draftId, parentId: parent.value, fields });
}
function confirm() {
  const t = selected.value;
  if (!t) return;
  const id = t.id;
  switch (action.value) {
    case "confirmParent":
      return apply({ type: "confirmParent", id, confirmed: true });
    case "complete":
      return apply({
        type: "complete",
        id,
        confirmed: true,
        value: typeof value.value === "number" ? value.value : undefined,
        checked: checked.value,
      });
    case "reopen":
      return apply({
        type: "reopen",
        id,
        to: previous.value ? "previous" : "TODO",
      });
    case "move":
      return apply({
        type: "move",
        id,
        parentId: parent.value,
        before: anchor.value,
      });
    case "archive":
    case "delete":
      return apply({ type: action.value, id });
  }
}
function shift(t: TaskRow, delta: -1 | 1) {
  const group = siblings(t),
    index = group.indexOf(t);
  return apply({
    type: "move",
    id: t.id,
    parentId: t.parentId,
    before: group[index + (delta === 1 ? 2 : -1)]?.id ?? null,
  });
}
function drop(t: TaskRow) {
  if (dragging.value && dragging.value !== t.id)
    void apply({
      type: "move",
      id: dragging.value,
      parentId: t.parentId,
      before: t.id,
    });
  dragging.value = undefined;
}
</script>
<template>
  <section class="panel tasks" aria-label="学习任务">
    <JournalEditor
      v-if="review"
      :task="review"
      @close="review = undefined"
      @saved="
        review = undefined;
        notice = '总结已保存到本机';
      "
    />
    <header class="page-head">
      <h2>学习任务</h2>
      <button
        v-if="tree && !tree.readOnly"
        class="secondary"
        @click="batch = true"
      >
        批量与依赖
      </button>
      <BatchEditor
        v-if="batch && tree"
        :tree="tree"
        :service="service"
        @close="batch = false"
        @saved="saved"
      />
      <button
        v-if="tree && !tree.readOnly"
        ref="addButton"
        class="primary"
        :disabled="busy || conflict"
        @click="open('create')"
      >
        <Plus :size="18" aria-hidden="true" />添加任务
      </button>
    </header>
    <p v-if="!action && error" role="alert">
      {{ error }} <button class="secondary" @click="load">重新加载</button>
    </p>
    <p v-else-if="notice" role="status">{{ notice }}</p>
    <template v-if="tree">
      <p v-if="!rows.length">还没有可见任务。可以从一个阶段或任务开始。</p>
      <p v-if="tree.readOnly">项目已归档，仅供查阅。</p>
      <article
        v-for="t in shown"
        :id="'task-' + t.id"
        :key="t.id"
        tabindex="-1"
        :aria-label="t.title"
        class="task route-node"
        :class="{ current: current === t.id }"
        :style="{ '--depth': t.depth - 1 }"
        @dragover.prevent
        @drop.prevent="drop(t)"
      >
        <div class="line">
          <button
            v-if="t.childCount"
            class="icon-button"
            :aria-label="(collapsed.has(t.id) ? '展开' : '收起') + t.title"
            :aria-expanded="!collapsed.has(t.id)"
            @click="
              collapsed.has(t.id) ? collapsed.delete(t.id) : collapsed.add(t.id)
            "
          >
            <component
              :is="collapsed.has(t.id) ? ChevronRight : ChevronDown"
              :size="18"
            />
          </button>
          <span
            v-if="!tree.readOnly"
            draggable="true"
            title="拖到目标任务前"
            class="grip"
            @dragstart="dragging = t.id"
            @dragend="dragging = undefined"
            ><GripVertical :size="18" aria-hidden="true"
          /></span>
          <div class="identity">
            <small
              >第 {{ t.depth }} 层 · {{ kinds[t.nodeType] }} ·
              {{
                t.executionMode === "RECURRING"
                  ? "周期任务"
                  : statuses[t.status]
              }}</small
            >
            <h3>{{ t.title }}</h3>
            <RouterLink
              v-if="t.executionMode === 'RECURRING'"
              :to="{ path: '/recurring', query: { task: t.id } }"
              >管理周期</RouterLink
            >
            <span v-if="current === t.id" class="pill">当前位置</span>
            <span v-if="t.nodeType === 'TASK' && t.childCount">章节</span>
            <span v-if="t.blocked.length"
              >等待前置 · {{ t.blocked.join("、") }}</span
            >
            <button
              v-for="edge in t.prerequisites"
              :key="edge.id"
              class="text-button"
              @click="locate(edge.prerequisiteNodeId)"
            >
              前置 ·
              {{
                rows.find((item) => item.id === edge.prerequisiteNodeId)
                  ?.title ?? "已隐藏"
              }}
            </button>
            <RouterLink
              v-if="!t.blocked.length && !tree.readOnly"
              class="action-link"
              :to="{
                path: '/focus',
                query: { project: projectId, task: t.id },
              }"
              >开始专注</RouterLink
            >
            <small v-if="t.dueAt"
              >截止 {{ new Date(t.dueAt).toLocaleString() }}</small
            >
          </div>
          <template v-if="!tree.readOnly && t.executionMode === 'ONCE'">
            <button
              v-if="t.status === 'AWAITING_CONFIRMATION'"
              class="primary"
              :disabled="busy || !!t.blocked.length"
              @click="open('confirmParent', t)"
            >
              确认父任务
            </button>
            <button
              v-else-if="t.status === 'DONE'"
              class="secondary"
              :disabled="busy"
              @click="open('reopen', t)"
            >
              重新开启
            </button>
            <button
              v-else-if="!t.childCount"
              class="secondary"
              :disabled="busy || !!t.blocked.length"
              @click="open('complete', t)"
            >
              <Check :size="16" aria-hidden="true" />完成
            </button>
          </template>
        </div>
        <details>
          <summary :aria-label="t.title + '的任务操作'">详情与操作</summary>
          <button
            v-if="t.status === 'DONE' && t.history.length && !tree.readOnly"
            class="secondary"
            @click="review = t"
          >
            写最终总结
          </button>
          <p v-if="t.description">{{ t.description }}</p>
          <p>
            优先级 {{ t.priority }} ·
            {{
              t.estimatedMinutes === null
                ? "未估时"
                : t.estimatedMinutes + " 分钟"
            }}
          </p>
          <p v-if="t.completionCriteria.note">
            完成标准 · {{ t.completionCriteria.note }}
          </p>
          <p v-if="t.legacyCompletedAt">
            旧版完成于 {{ new Date(t.legacyCompletedAt).toLocaleString() }}
          </p>
          <p v-for="(h, i) in t.history" :key="i">
            第 {{ i + 1 }} 次完成于 {{ new Date(h.completedAt).toLocaleString()
            }}<span v-if="h.reopenedAt"
              >，重开于 {{ new Date(h.reopenedAt).toLocaleString() }}</span
            >
          </p>
          <fieldset
            v-if="!tree.readOnly"
            class="line"
            :disabled="busy || conflict"
          >
            <button
              v-if="t.depth < 5 && t.executionMode === 'ONCE'"
              class="secondary"
              @click="open('create', t)"
            >
              添加子任务
            </button>
            <button
              v-if="
                !t.childCount &&
                t.status === 'TODO' &&
                t.executionMode === 'ONCE'
              "
              class="secondary"
              :disabled="!!t.blocked.length"
              @click="apply({ type: 'start', id: t.id })"
            >
              开始任务
            </button>
            <button class="secondary" @click="open('edit', t)">编辑</button>
            <button class="secondary" @click="open('move', t)">移动</button>
            <button
              v-if="t.position > 1"
              class="secondary"
              @click="shift(t, -1)"
            >
              上移
            </button>
            <button
              v-if="t.position < siblings(t).length"
              class="secondary"
              @click="shift(t, 1)"
            >
              下移
            </button>
            <button class="secondary" @click="open('archive', t)">归档</button>
            <button class="secondary danger" @click="open('delete', t)">
              删除
            </button>
          </fieldset>
        </details>
      </article>
      <details v-if="tree.hidden.length">
        <summary>已归档和已删除的任务（{{ tree.hidden.length }}）</summary>
        <div v-for="t in tree.hidden" :key="t.id" class="line">
          <span class="identity"
            >{{ t.title }} · {{ t.deletedAt ? "已删除" : "已归档" }}</span
          ><button
            v-if="!tree.readOnly"
            class="secondary"
            :disabled="busy || conflict"
            @click="apply({ type: 'restore', id: t.id })"
          >
            恢复
          </button>
        </div>
      </details>
    </template>
    <GlassModal
      v-if="action"
      :title="titles[action]"
      :busy="busy"
      @close="close"
    >
      <TaskEditor
        v-if="action === 'create' || action === 'edit'"
        :task="action === 'edit' ? selected : undefined"
        :busy="busy || conflict"
        @cancel="close"
        @save="save"
      />
      <form v-else-if="selected" @submit.prevent="confirm">
        <h3>{{ selected.title }}</h3>
        <fieldset :disabled="busy || conflict">
          <template v-if="action === 'move'">
            <label
              >移到<select v-model="parent" @change="anchor = null">
                <option :value="null">项目根层</option>
                <option
                  v-for="r in rows.filter(
                    (r) =>
                      r.id !== selected?.id &&
                      r.executionMode === 'ONCE' &&
                      r.depth < 5,
                  )"
                  :key="r.id"
                  :value="r.id"
                >
                  {{ r.title }} 下
                </option>
              </select></label
            >
            <label
              >插入位置<select v-model="anchor">
                <option :value="null">同级末尾</option>
                <option
                  v-for="r in rows.filter(
                    (r) => r.parentId === parent && r.id !== selected?.id,
                  )"
                  :key="r.id"
                  :value="r.id"
                >
                  {{ r.title }} 之前
                </option>
              </select></label
            >
          </template>
          <template v-if="action === 'complete'">
            <p v-if="selected.completionCriteria.note">
              {{ selected.completionCriteria.note }}
            </p>
            <template v-if="selected.completionMode === 'METRIC'"
              ><label
                >核对当前值（目标
                {{ selected.completionCriteria.target }}）<input
                  v-model="value"
                  type="number"
                  step="any"
                  required /></label
              ><small>{{
                ready
                  ? "已达标，请确认完成。"
                  : "仅用于本次核对，未达标不能完成。"
              }}</small></template
            >
            <template v-if="selected.completionMode === 'CHECKLIST'"
              ><label v-for="(item, i) in items" :key="i" class="line"
                ><input v-model="checked[i]" type="checkbox" />{{ item }}</label
              ></template
            >
          </template>
          <p v-if="action === 'confirmParent'">
            所有可见子任务已完成。确认后此任务才会完成。
          </p>
          <template v-if="action === 'reopen'">
            <p v-if="selected.childCount">请先重开具体子任务。</p>
            <template v-else>
              <label
                v-if="last === 'TODO' || last === 'IN_PROGRESS'"
                class="line"
                ><input
                  v-model="previous"
                  type="radio"
                  :value="true"
                />恢复完成前状态（{{ statuses[last] }}）</label
              >
              <small v-else>没有可恢复的叶子状态，请回到待办。</small>
              <label class="line"
                ><input
                  v-model="previous"
                  type="radio"
                  :value="false"
                />回到待办</label
              ></template
            >
          </template>
          <p v-if="action === 'delete' || action === 'archive'">
            将{{
              action === "delete" ? "删除" : "归档"
            }}本任务，隐藏全部后代（含
            {{ selected.childCount }}
            个直接可见子任务）。保留历史，可在隐藏列表恢复。
          </p>
        </fieldset>
        <div class="dialog-actions">
          <button
            class="secondary"
            type="button"
            :disabled="busy"
            @click="close"
          >
            取消
          </button>
          <button
            v-if="!(action === 'reopen' && selected.childCount)"
            class="primary"
            :disabled="busy || conflict || (action === 'complete' && !ready)"
          >
            {{
              action === "delete"
                ? "确认删除"
                : action === "archive"
                  ? "确认归档"
                  : titles[action]
            }}
          </button>
        </div>
      </form>
      <p v-if="error" role="alert">
        {{ error }}
        <button v-if="conflict" class="secondary" @click="load">
          重新加载
        </button>
      </p>
    </GlassModal>
  </section>
</template>
<style scoped>
.tasks {
  margin-top: 1.25rem;
  overflow-wrap: anywhere;
}
.task {
  padding: 1rem 0 1rem clamp(0.5rem, 2vw, 1rem);
  margin-block: 1rem;
  border-left: 3px solid var(--controlBorder);
  margin-left: calc(var(--depth) * clamp(0.4rem, 2vw, 1.65rem));
  background: var(--surface);
  border-radius: 0.4rem;
}
.line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.identity {
  flex: 1 1 9rem;
  min-width: 0;
}
h2,
h3 {
  margin: 0;
}
h3 {
  font-size: 1.08rem;
}
small,
.grip {
  color: var(--textMuted);
}
.grip {
  cursor: grab;
  display: grid;
  place-items: center;
  min-height: 44px;
}
.line input {
  width: 1.25rem;
  margin: 0;
}
[role="alert"] {
  color: var(--danger);
}
summary {
  width: fit-content;
}
</style>
