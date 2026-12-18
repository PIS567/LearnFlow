import type { Activity, Session } from "@learnflow/schemas";
import { businessDay, instant } from "./timer";
// Carry milliseconds across pauses and date boundaries before attributing whole seconds.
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
export function activityDays(a: Activity, session?: Session) {
  if (!a.durationSeconds) return new Map<string, number>();
  if (session) return dailySeconds(session.intervals);
  if (a.startedAt && a.endedAt)
    return dailySeconds([{ start: a.startedAt, end: a.endedAt }]);
  return new Map<string, number>([[a.logDate, a.durationSeconds]]);
}
export function allocateDays(
  slices: Map<string, number>,
  part: number,
  total: number,
) {
  let elapsed = 0,
    last = 0;
  return [...slices].map(([date, seconds]) => {
    elapsed += seconds;
    const share = Number(
      (BigInt(Math.min(elapsed, total)) * BigInt(part)) / BigInt(total),
    );
    const result = { date, seconds: share - last };
    last = share;
    return result;
  });
}
