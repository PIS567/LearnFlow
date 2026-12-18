import { businessDateSchema } from "@learnflow/schemas";
import type { BusinessDate } from "@learnflow/shared-types";
const dayMs = 86_400_000;
export function addDays(day: string, count: number) {
  return businessDateSchema.parse(
    new Date(Date.parse(day + "T00:00:00Z") + count * dayMs)
      .toISOString()
      .slice(0, 10),
  );
}
export function dayDistance(first: string, last: string) {
  return Math.round(
    (Date.parse(last + "T00:00:00Z") - Date.parse(first + "T00:00:00Z")) /
      dayMs,
  );
}
export function weekday(day: string) {
  return new Date(day + "T00:00:00Z").getUTCDay() || 7;
}
export function dateInZone(instant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instant));
  return businessDateSchema.parse(
    ["year", "month", "day"]
      .map((key) =>
        parts
          .find((part) => part.type === key)
          ?.value.padStart(key === "year" ? 4 : 2, "0"),
      )
      .join("-"),
  );
}
export function weekStart(day: BusinessDate) {
  return addDays(day, 1 - weekday(day));
}
export function monthStart(day: BusinessDate) {
  return businessDateSchema.parse(day.slice(0, 8) + "01");
}
export function monthEnd(day: BusinessDate) {
  const start = new Date(monthStart(day) + "T00:00:00Z");
  start.setUTCMonth(start.getUTCMonth() + 1);
  return addDays(start.toISOString().slice(0, 10), -1);
}
