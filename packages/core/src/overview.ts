import type { ProjectStorage } from "@learnflow/storage";
import type { EntityId, WorkspaceId } from "@learnflow/shared-types";
import type { Session } from "@learnflow/schemas";
import { history } from "./learning";
import { progress, summarize } from "./progress";
import { visibleTasks } from "./derived";
import { businessDay, instant, TimerService, clock } from "./timer";
import type { Environment } from "./metrics";
function shift(day: string, n: number) {
  const d = new Date(day + "T12:00:00");
  d.setDate(d.getDate() + n);
  return businessDay(d.toISOString());
}
// Carry millisecond remainders across pauses and day boundaries. Never round each slice independently.
export function dailySeconds(intervals: Session["intervals"]) {
  const map = new Map<string, number>();
  let carry = 0;
  for (const { start, end } of intervals) {
    if (!end) continue;
    let cursor = Date.parse(start);
    const stop = Date.parse(end);
    while (cursor < stop) {
      const d = new Date(cursor);
      d.setHours(24, 0, 0, 0);
      const next = Math.min(stop, d.getTime());
      const day = businessDay(instant(cursor));
      carry += next - cursor;
      map.set(day, (map.get(day) ?? 0) + Math.floor(carry / 1000));
      carry %= 1000;
      cursor = next;
    }
  }
  return map;
}
export class OverviewService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  library() {
    return this.db.transaction(this.space, async (tx) => {
      const [items, events, activities, projects] = await Promise.all([
        tx.all("metrics"),
        tx.all("events"),
        history(tx),
        tx.projects.list(),
      ]);
      const result = new Map<
        EntityId,
        { last: string; main: ReturnType<typeof summarize> | undefined }
      >();
      for (const p of projects) {
        const m = items.find(
          (x) => x.projectId === p.id && !x.deletedAt && x.isPrimary,
        );
        const live = events.filter((e) => !e.deletedAt && e.projectId === p.id);
        const latest =
          live
            .map((e) => businessDay(e.occurredAt))
            .sort()
            .at(-1) ?? "";
        const day = activities.find((a) => a.projectId === p.id)?.logDate ?? "";
        result.set(p.id, {
          last: day > latest ? day : latest,
          main: m
            ? summarize(
                m,
                live.filter((e) => e.metricId === m.id),
              )
            : undefined,
        });
      }
      return result;
    });
  }
  async read() {
    const timer = new TimerService(this.db, this.space, this.env);
    const session = await timer.current();
    if (session && !session.endedAt && clock(session, this.env.now()).due)
      await timer.act(session.id, "recover", session.version);
    return this.db.transaction(this.space, async (tx) => {
      const now = this.env.now(),
        today = businessDay(now),
        projects = await tx.projects.list(),
        activities = await history(tx);
      const sessions = (await tx.all("sessions")).filter((s) => !s.deletedAt);
      const bySession = new Map(sessions.map((s) => [s.id, s]));
      const totals = new Map<string, number>(),
        done = new Map<string, number>();
      let focus = 0,
        tomatoes = 0;
      for (const a of activities) {
        const s = a.sourceSessionId
          ? bySession.get(a.sourceSessionId)
          : undefined;
        if (!a.durationSeconds) continue;
        const slices = s
          ? dailySeconds(s.intervals)
          : a.startedAt && a.endedAt
            ? dailySeconds([{ start: a.startedAt, end: a.endedAt }])
            : new Map([[a.logDate, a.durationSeconds]]);
        for (const [day, value] of slices)
          totals.set(day, (totals.get(day) ?? 0) + value);
        if (s) {
          focus += slices.get(today) ?? 0;
          if (
            s.timerMode === "POMODORO" &&
            s.status === "COMPLETED" &&
            s.endedAt &&
            s.durationSeconds === s.plannedSeconds &&
            businessDay(s.endedAt) === today
          )
            tomatoes++;
        }
      }
      const edges = (await tx.all("dependencies")).filter((e) => !e.deletedAt);
      const todayTasks: {
        id: EntityId;
        projectId: EntityId;
        project: string;
        title: string;
        due: string;
        priority: number;
        blocked: boolean;
        done: boolean;
        overdue: boolean;
        executable: boolean;
      }[] = [];
      for (const p of projects) {
        const rows = await visibleTasks(tx, p.id);
        for (const t of rows) {
          if (t.nodeType === "STAGE") continue;
          if (t.status === "DONE" && t.completedAt) {
            const day = businessDay(t.completedAt);
            done.set(day, (done.get(day) ?? 0) + 1);
          }
          if (p.status !== "ACTIVE" || !t.dueAt || t.executionMode !== "ONCE")
            continue;
          const day = businessDay(t.dueAt);
          if (day > today || (day < today && t.status === "DONE")) continue;
          const blocked = edges.some(
            (e) =>
              e.nodeId === t.id &&
              !rows.some(
                (r) => r.id === e.prerequisiteNodeId && r.status === "DONE",
              ),
          );
          todayTasks.push({
            id: t.id,
            projectId: p.id,
            project: p.title,
            title: t.title,
            due: t.dueAt,
            priority: p.priority,
            blocked,
            done: t.status === "DONE",
            overdue: day < today,
            executable:
              !blocked &&
              t.status !== "DONE" &&
              !rows.some((c) => c.parentId === t.id),
          });
        }
      }
      todayTasks.sort(
        (a, b) =>
          a.due.localeCompare(b.due) ||
          b.priority - a.priority ||
          a.id.localeCompare(b.id),
      );
      const active = projects.filter((p) => p.status === "ACTIVE");
      const last = (id: EntityId) =>
        activities.find((a) => a.projectId === id)?.logDate ?? "";
      active.sort(
        (a, b) =>
          last(b.id).localeCompare(last(a.id)) ||
          b.createdAt.localeCompare(a.createdAt) ||
          a.id.localeCompare(b.id),
      );
      const cards = await Promise.all(
        active.slice(0, 3).map(async (p) => ({
          id: p.id,
          title: p.title,
          main: (await progress(tx, p.id)).main,
          last: last(p.id),
        })),
      );
      const through = totals.get(today) ? today : shift(today, -1);
      let streak = 0;
      while (totals.get(shift(through, -streak))) streak++;
      const offset = (new Date(today + "T12:00:00").getDay() + 6) % 7;
      const week = Array.from({ length: 7 }, (_, i) => {
        const date = shift(today, i - offset);
        return {
          date,
          seconds: totals.get(date) ?? 0,
          done: done.get(date) ?? 0,
          future: date > today,
        };
      });
      const elapsed = week.filter((d) => !d.future);
      const peak = Math.max(1, ...elapsed.map((d) => d.seconds));
      return {
        today,
        focus,
        tomatoes,
        streak,
        through,
        seconds: totals.get(today) ?? 0,
        completed: done.get(today) ?? 0,
        active: active.map((p) => ({ id: p.id, title: p.title })),
        cards,
        tasks: todayTasks,
        next: todayTasks.find((t) => t.executable),
        running: sessions.some((s) => !s.endedAt),
        week: week.map((d) => ({ ...d, height: (d.seconds / peak) * 100 })),
        total: elapsed.reduce((s, d) => s + d.seconds, 0),
        recent: activities.slice(0, 3),
      };
    });
  }
}
