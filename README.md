# LearnFlow

**零门槛、纯本地的个人学习进度与专注看板。** 把 ChatGPT / DeepSeek / Claude 生成的学习计划一键导入成可追踪项目，区分「完成多少 / 学了多久 / 掌握几分」，打开浏览器 10 秒开始用。

## 核心亮点

- **AI 学习计划一键导入**：无需配置 API Key。复制内置提示词给任意 AI，粘贴返回的 JSON（自动识别 Markdown 代码块），预览后一键创建项目、主指标与分阶段任务清单。内置示例计划，点两下即可体验。
- **异构学习指标独立追踪**：一本书记「已读页数（累计相加）」、一门课记「完成章节」、备考记「模考分数（取最新或最高）」；同时把 **主进度、累计专注时长、掌握度自评（1–5 分）** 分开展示，不把坐了多久误当成学会了多少。
- **轻量一键任务清单**：按阶段分组，点一下勾选即完成，随时添加、删除，并可直接从单个任务进入专注计时。
- **可恢复的专注计时器**：支持番茄钟（25+5 / 50+10 / 自定义）、倒计时、正计时与沉浸模式。基于持久化时间戳计算，切后台或刷新不丢失进度；休息时段单独计量，不计入专注时长。
- **四套 Glass 皮肤 & 纯本地隐私优先**：内置 `Glass Light`、`Glass Dark`、`Warm Glass`、`Nature Glass` 四套皮肤，支持浅色 / 深色 / 跟随系统与窄屏适配。数据保存在本机浏览器 IndexedDB，无账号、无后端、无追踪，支持 JSON 一键备份与恢复。

## 快速开始

安装 Node.js（>= 20）与 pnpm 后运行：

```sh
pnpm install
pnpm dev
```

打开终端输出的地址（默认 `http://localhost:5173`）即可直接使用，无需环境变量、数据库或 API 密钥。完整操作说明见 [使用文档](USER-GUIDE.md)。

## 常用脚本

```sh
pnpm check       # Prettier 格式检查 + ESLint + TypeScript 类型检查 + Vitest 单元测试
pnpm build       # 构建纯静态产物到 dist/
pnpm preview     # 本地预览生产构建
pnpm test:e2e    # 构建并运行 Playwright 端到端测试
```

首次运行浏览器测试前先安装 Chromium：

```sh
pnpm exec playwright install --no-shell chromium
```

## 技术栈与目录结构

- **技术栈**：Vue 3 · TypeScript · Vite · Vue Router · Dexie (IndexedDB) · Lucide Icons · Vitest · Playwright

```text
src/
  types.ts              # 精简领域类型定义
  domain.ts             # 指标聚合、今日统计、时长格式化等纯函数
  db.ts                 # Dexie 本地数据库与 JSON 备份恢复
  ai-plan.ts            # AI 学习计划提示词模板与 JSON 解析器
  theme.ts              # 主题切换与偏好持久化
  themes/               # 四套 Glass JSON 调色板
  styles/               # 语义令牌与响应式样式
  components/           # 弹窗、表单、AI 导入、备份、主题
  views/                # 今日首页、项目列表、项目详情、专注计时
tests/
  unit/                 # 纯函数与解析器单元测试
  e2e/                  # Playwright 完整核心闭环测试
```

## 开源许可

本项目采用 [MIT License](LICENSE) 开源。
