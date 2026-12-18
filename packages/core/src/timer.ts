import {
  businessDateSchema,
  utcInstantSchema,
  decimalValueSchema,
  durationSecondsSchema,
  timerInput,
  type Session,
  type TimerInput,
} from "@learnflow/schemas";
import type {
  EntityId,
  WorkspaceId,
  UtcInstant,
} from "@learnflow/shared-types";
import type { ProjectStorage, ProjectTransaction } from "@learnflow/storage";
import { writable, type Environment, nextVersion } from "./metrics";
import { visibleTasks } from "./derived";
export const instant = (ms: number) =>
  utcInstantSchema.parse(new Date(ms).toISOString());
export function businessDay(time: string) {
  const d = new Date(time);
  return businessDateSchema.parse(
    new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10),
  );
}
export function clock(s: Session, now: UtcInstant) {
  const last = s.intervals.at(-1)!;
  const previous = s.intervals.reduce(
    (n, i) => n + (i.end ? Date.parse(i.end) - Date.parse(i.start) : 0),
    0,
  );
  const moving = last.end ? 0 : Date.parse(now) - Date.parse(last.start);
  const elapsed = previous + moving;
  const limit = s.plannedSeconds === null ? null : s.plannedSeconds * 1000;
  const anomaly =
    !s.endedAt &&
    (now < (last.end ?? last.start) || (limit === null && elapsed > 86400000));
  const due = limit !== null && elapsed >= limit && s.status === "RUNNING";
  const end = due ? instant(Date.parse(now) - (elapsed - limit!)) : now;
  const seconds = s.endedAt
    ? s.durationSeconds
    : Math.max(0, Math.floor(Math.min(elapsed, limit ?? Infinity) / 1000));
  return {
    anomaly,
    due,
    end,
    seconds,
    display:
      s.plannedSeconds === null
        ? seconds
        : Math.max(0, s.plannedSeconds - seconds),
  };
}
async function checkTarget(
  tx: ProjectTransaction,
  p: EntityId | null,
  node: EntityId | null,
) {
  if (!p) return;
  await writable(tx, p);
  if (!node) return;
  const tasks = await visibleTasks(tx, p);
  if (!tasks.some((t) => t.id === node)) throw Error("任务不可用，请重新选择");
  if (
    (await tx.all("dependencies")).some(
      (e) =>
        !e.deletedAt &&
        e.nodeId === node &&
        !tasks.some(
          (t) => t.id === e.prerequisiteNodeId && t.status === "DONE",
        ),
    )
  )
    throw Error("请先完成前置任务");
}
export class TimerService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  current() {
    return this.db.transaction(
      this.space,
      async (tx) =>
        (await tx.all("sessions"))
          .filter((s) => !s.deletedAt)
          .sort(
            (a, b) =>
              Number(!!a.endedAt) - Number(!!b.endedAt) ||
              b.createdAt.localeCompare(a.createdAt) ||
              b.id.localeCompare(a.id),
          )[0] as Session | undefined,
    );
  }
  start(raw: TimerInput) {
    const input = timerInput.parse(raw);
    return this.db.transaction(this.space, async (tx) => {
      const sessions = await tx.all("sessions"),
        prior = sessions.find((s) => s.id === input.id);
      if (prior) {
        if (
          Object.entries(input).some(
            ([k, v]) => prior[k as keyof Session] !== v,
          )
        )
          throw Error("会话 ID 冲突");
        return prior;
      }
      if (sessions.some((s) => !s.deletedAt && !s.endedAt))
        throw Error("已有计时，请返回当前会话");
      await checkTarget(tx, input.projectId, input.nodeId);
      const now = this.env.now(),
        zero = durationSecondsSchema.parse(0);
      const row: Session = {
        ...input,
        workspaceId: this.space,
        createdAt: now,
        updatedAt: now,
        version: "1",
        deletedAt: null,
        startedAt: now,
        endedAt: null,
        pausedAt: null,
        durationSeconds: zero,
        pausedSeconds: zero,
        note: null,
        status: "RUNNING",
        intervals: [{ start: now, end: null }],
      };
      await tx.save("sessions", row);
      return row;
    });
  }
  act(
    id: EntityId,
    action: "pause" | "resume" | "finish" | "interrupt" | "recover",
    expected: string,
    confirmedAt?: UtcInstant,
  ) {
    return this.db.transaction(this.space, async (tx) => {
      const s = (await tx.all("sessions")).find(
        (s) => s.id === id && !s.deletedAt,
      );
      if (!s) throw Error("会话不存在");
      if (s.endedAt) return s;
      if (s.version !== expected) throw Error("计时已有变化，请重新读取");
      const now = confirmedAt ?? this.env.now(),
        state = clock(s, now);
      if (
        state.anomaly &&
        (!confirmedAt ||
          now < (s.intervals.at(-1)!.end ?? s.intervals.at(-1)!.start))
      )
        throw Error("设备时间异常，请核对结束时刻");
      if (action === "recover" && !state.due) return s;
      const end = state.end,
        last = s.intervals.at(-1)!;
      const finishing =
        state.due || action === "finish" || action === "interrupt";
      if (!finishing) {
        if (action === "pause" && s.status === "RUNNING") {
          last.end = end;
          s.pausedAt = end;
          s.status = "PAUSED";
        } else if (action === "resume" && s.status === "PAUSED") {
          s.intervals.push({ start: end, end: null });
          s.pausedAt = null;
          s.status = "RUNNING";
        } else return s;
      } else {
        last.end ??= end;
        s.endedAt = end;
        s.pausedAt = null;
        s.status =
          state.due || (!s.plannedSeconds && action === "finish")
            ? "COMPLETED"
            : "INTERRUPTED";
      }
      s.durationSeconds = durationSecondsSchema.parse(state.seconds);
      s.pausedSeconds = durationSecondsSchema.parse(
        Math.floor((Date.parse(end) - Date.parse(s.startedAt)) / 1000) -
          state.seconds,
      );
      s.updatedAt = now;
      s.version = nextVersion(s.version);
      await tx.save("sessions", s);
      if (finishing && s.phase === "FOCUS") await this.settle(tx, s);
      return s;
    });
  }
  private async settle(tx: ProjectTransaction, s: Session) {
    const meta = {
      workspaceId: this.space,
      createdAt: s.updatedAt,
      updatedAt: s.updatedAt,
      deletedAt: null,
      version: "1",
    };
    const activityId = this.env.newId(),
      projectId = s.projectId;
    await tx.save("activities", {
      ...meta,
      id: activityId,
      projectId,
      logDate: businessDay(s.startedAt),
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      durationSeconds: s.durationSeconds,
      source: "TIMER",
      sourceSessionId: s.id,
      content: "专注学习",
      memo: "",
      eventId: null,
    });
    if (!projectId) return;
    if (s.nodeId)
      await tx.save("allocations", {
        ...meta,
        id: this.env.newId(),
        activityId,
        projectId,
        taskId: s.nodeId,
        allocatedDurationSeconds: s.durationSeconds,
      });
    for (const m of await tx.all("metrics")) {
      if (
        m.deletedAt ||
        m.projectId !== projectId ||
        m.inputMode !== "TIMER" ||
        m.metricRole !== "INVESTMENT" ||
        m.metricType !== "DURATION" ||
        m.aggregation !== "SUM" ||
        !["秒", "分钟"].includes(m.unit)
      )
        continue;
      const value =
        m.unit === "秒"
          ? String(s.durationSeconds)
          : (s.durationSeconds / 60).toFixed(4);
      await tx.save("events", {
        id: this.env.newId(),
        workspaceId: this.space,
        version: "1",
        createdAt: s.updatedAt,
        deletedAt: null,
        metricId: m.id,
        projectId,
        nodeId: s.nodeId,
        operation: "ADD",
        sourceKey: "timer/" + s.id,
        note: null,
        value: decimalValueSchema.parse(value),
        occurredAt: s.endedAt!,
      });
    }
  }
}
