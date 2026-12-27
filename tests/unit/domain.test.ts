import { describe, expect, it } from "vitest";
import {
  computeMetricValue,
  computeProgressPercent,
  computeTodayStats,
  formatClock,
  formatDuration,
} from "../../src/domain";
import type { FocusSession, ProgressLog, Task } from "../../src/types";

function makeLog(value: number | null, createdAt: number): ProgressLog {
  return {
    id: `l-${createdAt}-${value}`,
    projectId: "p1",
    value,
    note: "",
    createdAt,
  };
}

function makeSession(
  endedAt: number,
  durationSeconds: number,
  mode: FocusSession["mode"] = "POMODORO",
  completed = true,
): FocusSession {
  return {
    id: `s-${endedAt}`,
    projectId: "p1",
    taskId: null,
    mode,
    plannedMinutes: mode === "STOPWATCH" ? null : 25,
    durationSeconds,
    completed,
    startedAt: endedAt - durationSeconds * 1000,
    endedAt,
  };
}

function makeTask(done: boolean, doneAt: number | null): Task {
  return {
    id: `t-${doneAt ?? "open"}`,
    projectId: "p1",
    title: "任务",
    stage: "",
    done,
    doneAt,
    order: 0,
    createdAt: 1000,
  };
}

describe("computeMetricValue", () => {
  it("sums numeric logs in SUM mode and ignores note-only logs", () => {
    expect(computeMetricValue("SUM", [])).toBe(0);
    expect(
      computeMetricValue("SUM", [
        makeLog(20, 1),
        makeLog(null, 2),
        makeLog(15, 3),
      ]),
    ).toBe(35);
  });

  it("returns latest numeric log in LATEST mode", () => {
    expect(computeMetricValue("LATEST", [])).toBeNull();
    expect(
      computeMetricValue("LATEST", [
        makeLog(62, 100),
        makeLog(76, 300),
        makeLog(null, 400),
        makeLog(70, 200),
      ]),
    ).toBe(76);
  });

  it("returns highest numeric log in MAX mode", () => {
    expect(computeMetricValue("MAX", [])).toBeNull();
    expect(
      computeMetricValue("MAX", [
        makeLog(62, 1),
        makeLog(88, 2),
        makeLog(74, 3),
      ]),
    ).toBe(88);
  });
});

describe("computeProgressPercent", () => {
  it("calculates percentage and clamps at 100", () => {
    expect(computeProgressPercent(35, 300)).toBe(12);
    expect(computeProgressPercent(350, 300)).toBe(100);
    expect(computeProgressPercent(0, 100)).toBe(0);
  });

  it("returns null when current or target is missing/non-positive", () => {
    expect(computeProgressPercent(null, 100)).toBeNull();
    expect(computeProgressPercent(10, null)).toBeNull();
    expect(computeProgressPercent(10, 0)).toBeNull();
  });
});

describe("computeTodayStats", () => {
  it("computes today focus, completed pomodoros, tasks done, and streak days", () => {
    const day = 24 * 60 * 60 * 1000;
    const now = new Date(2026, 11, 27, 15, 0, 0).getTime();
    const sessions = [
      makeSession(now - 3600_000, 1500, "POMODORO", true),
      makeSession(now - 1800_000, 600, "POMODORO", false),
      makeSession(now - day, 1200, "COUNTDOWN", true),
      makeSession(now - 2 * day, 900, "STOPWATCH", true),
      makeSession(now - 4 * day, 900, "STOPWATCH", true),
    ];
    const tasks = [
      makeTask(true, now - 5000),
      makeTask(true, now - day),
      makeTask(false, null),
    ];

    const stats = computeTodayStats(sessions, tasks, now);
    expect(stats.focusSecondsToday).toBe(2100);
    expect(stats.completedPomodorosToday).toBe(1);
    expect(stats.tasksDoneToday).toBe(1);
    expect(stats.streakDays).toBe(3);
  });
});

describe("formatting helpers", () => {
  it("formats durations and clocks cleanly", () => {
    expect(formatDuration(45)).toBe("45 秒");
    expect(formatDuration(1500)).toBe("25 分钟");
    expect(formatDuration(4800)).toBe("1 小时 20 分");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(3661)).toBe("01:01:01");
  });
});
