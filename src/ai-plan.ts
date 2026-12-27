import { CATEGORIES } from "./domain";
import type { CategoryId, MetricMode, ParsedAiPlan } from "./types";

const VALID_CATEGORIES = new Set<string>(CATEGORIES.map((c) => c.id));
const VALID_MODES = new Set<string>(["SUM", "LATEST", "MAX"]);

export function buildAiPrompt(topic = ""): string {
  const goalLine = topic.trim()
    ? `请为我制定「${topic.trim()}」的学习计划`
    : "请为我制定一份可执行的学习计划（把这里替换成你想学的内容）";
  return `${goalLine}，并严格输出一个 JSON 代码块（不要在 JSON 内写注释），格式如下：

\`\`\`json
{
  "title": "项目名称（简洁明了）",
  "category": "reading | course | exam | language | programming | skill | academic | other",
  "goal": "一句话描述达成标准",
  "metric": {
    "name": "主进度指标名称（如：已读页数、完成章节、模考分数）",
    "unit": "单位（如：页、章、分、次、题）",
    "mode": "SUM | LATEST | MAX",
    "target": 100
  },
  "tasks": [
    { "stage": "第一阶段：打基础", "title": "具体可执行的学习任务" },
    { "stage": "第二阶段：实战练习", "title": "具体可执行的学习任务" }
  ]
}
\`\`\`

要求：
1. mode 说明：累计型（页数/章节/题数）填 SUM；分数/评分取最近一次填 LATEST；取最高记录填 MAX。
2. tasks 控制在 5~12 条，每条拆解到 30~60 分钟可完成的粒度。`;
}

export const SAMPLE_AI_PLAN_JSON = `{
  "title": "精读《设计心理学》",
  "category": "reading",
  "goal": "读完日常物品设计原理并能用示能、意符分析 3 个常见产品",
  "metric": {
    "name": "已读页数",
    "unit": "页",
    "mode": "SUM",
    "target": 300
  },
  "tasks": [
    { "stage": "第一阶段：核心概念", "title": "阅读第 1 章：日常物品的精神病理学" },
    { "stage": "第一阶段：核心概念", "title": "阅读第 2 章：日常操作心理学（七阶段模型）" },
    { "stage": "第一阶段：核心概念", "title": "整理示能、意符、约束、反馈四个概念笔记" },
    { "stage": "第二阶段：进阶与实践", "title": "阅读第 3–4 章：头脑中的知识与知道该做什么" },
    { "stage": "第二阶段：进阶与实践", "title": "阅读第 5–7 章：人为差错与以人为本的设计" },
    { "stage": "第二阶段：进阶与实践", "title": "挑选 3 个手机 App 写出设计优缺点分析" }
  ]
}`;

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function parseAiPlan(raw: string): ParsedAiPlan {
  const cleaned = raw.trim();
  if (!cleaned) {
    throw new Error("请先粘贴 AI 生成的 JSON 学习计划。");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(cleaned));
  } catch {
    throw new Error(
      "未能解析出合法的 JSON，请确认已完整复制 AI 输出的 JSON 对象。",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSON 顶层必须是一个对象。");
  }
  const obj = parsed as Record<string, unknown>;
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  if (!title) {
    throw new Error("缺少项目名称（title 字段）。");
  }

  const rawCategory =
    typeof obj.category === "string" ? obj.category.trim().toLowerCase() : "";
  const category: CategoryId = VALID_CATEGORIES.has(rawCategory)
    ? (rawCategory as CategoryId)
    : "other";

  const goal = typeof obj.goal === "string" ? obj.goal.trim() : "";

  const metricObj =
    obj.metric && typeof obj.metric === "object"
      ? (obj.metric as Record<string, unknown>)
      : {};
  const metricName =
    typeof metricObj.name === "string" && metricObj.name.trim()
      ? metricObj.name.trim()
      : "完成进度";
  const metricUnit =
    typeof metricObj.unit === "string" && metricObj.unit.trim()
      ? metricObj.unit.trim()
      : "项";
  const rawMode =
    typeof metricObj.mode === "string"
      ? metricObj.mode.trim().toUpperCase()
      : "SUM";
  const metricMode: MetricMode = VALID_MODES.has(rawMode)
    ? (rawMode as MetricMode)
    : "SUM";
  const rawTarget = metricObj.target;
  const metricTarget =
    typeof rawTarget === "number" && Number.isFinite(rawTarget) && rawTarget > 0
      ? rawTarget
      : null;

  const tasks: { stage: string; title: string }[] = [];
  if (Array.isArray(obj.tasks)) {
    for (const item of obj.tasks) {
      if (typeof item === "string" && item.trim()) {
        tasks.push({ stage: "", title: item.trim() });
      } else if (item && typeof item === "object") {
        const entry = item as Record<string, unknown>;
        const taskTitle =
          typeof entry.title === "string" ? entry.title.trim() : "";
        if (!taskTitle) continue;
        const stage = typeof entry.stage === "string" ? entry.stage.trim() : "";
        tasks.push({ stage, title: taskTitle });
      }
    }
  }

  return {
    title,
    category,
    goal,
    metricName,
    metricUnit,
    metricMode,
    metricTarget,
    tasks,
  };
}
