import { describe, expect, it } from "vitest";
import {
  buildAiPrompt,
  parseAiPlan,
  SAMPLE_AI_PLAN_JSON,
} from "../../src/ai-plan";

describe("ai-plan", () => {
  it("parses the built-in sample plan", () => {
    const plan = parseAiPlan(SAMPLE_AI_PLAN_JSON);
    expect(plan.title).toBe("精读《设计心理学》");
    expect(plan.category).toBe("reading");
    expect(plan.metricMode).toBe("SUM");
    expect(plan.metricTarget).toBe(300);
    expect(plan.tasks.length).toBe(6);
  });

  it("extracts JSON wrapped in markdown code fences and surrounding prose", () => {
    const raw = `好的，这是你的学习计划：

\`\`\`json
{
  "title": "雅思口语冲刺",
  "category": "language",
  "goal": "目标 7 分",
  "metric": { "name": "模考分", "unit": "分", "mode": "LATEST", "target": 7 },
  "tasks": [
    "Part 1 高频话题练习",
    { "stage": "进阶", "title": "Part 2 串题练习" }
  ]
}
\`\`\`

祝你学习顺利！`;
    const plan = parseAiPlan(raw);
    expect(plan.title).toBe("雅思口语冲刺");
    expect(plan.category).toBe("language");
    expect(plan.metricMode).toBe("LATEST");
    expect(plan.tasks).toEqual([
      { stage: "", title: "Part 1 高频话题练习" },
      { stage: "进阶", title: "Part 2 串题练习" },
    ]);
  });

  it("normalizes unknown category and metric mode", () => {
    const plan = parseAiPlan(
      JSON.stringify({
        title: "自定义技能",
        category: "unknown-cat",
        metric: { name: "次数", unit: "次", mode: "AVG", target: -5 },
        tasks: [],
      }),
    );
    expect(plan.category).toBe("other");
    expect(plan.metricMode).toBe("SUM");
    expect(plan.metricTarget).toBeNull();
  });

  it("throws friendly errors for empty, malformed, or untitled input", () => {
    expect(() => parseAiPlan("   ")).toThrow("请先粘贴");
    expect(() => parseAiPlan("not json")).toThrow("合法的 JSON");
    expect(() => parseAiPlan(JSON.stringify({ tasks: [] }))).toThrow("title");
  });

  it("includes the user topic in the generated prompt", () => {
    expect(buildAiPrompt("Rust 入门")).toContain("Rust 入门");
  });
});
