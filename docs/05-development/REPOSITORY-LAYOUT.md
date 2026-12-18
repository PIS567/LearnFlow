# GitHub 项目文件结构

设计基线 0.1 · 2026-12-09 · 维护角色：项目维护者

仓库使用 pnpm workspace。已启用 apps/web 和 core、shared-types、schemas、storage、ui-tokens 五个共享包。pnpm-lock.yaml、Node 版本、CI、类型检查及浏览器验收配置均已提交。其余预留模块由对应工作单启用。

```text
LearnFlow/
├── .github/
│   ├── ISSUE_TEMPLATE/{development,bug}.md
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/ci.yml              冻结安装、检查、构建与浏览器测试
├── apps/
│   ├── web/                          V0.1 Vue 3 与 PWA
│   ├── api/                          V0.5 NestJS 模块化单体
│   ├── android/                      V2.0 Capacitor 封装
│   └── miniapp/                      V2.0 微信小程序
├── packages/
│   ├── core/                         项目、树、计时、日志用例
│   ├── shared-types/                 跨端公共类型
│   ├── schemas/                      运行时校验、交换格式版本
│   ├── progress-engine/              纯指标聚合，由 core 引用 src/
│   ├── storage/                      事务端口与本地适配器
│   ├── sync-engine/                  推拉、冲突、重试
│   ├── theme-engine/                 皮肤注册和明暗解析
│   └── ui-tokens/tokens.json         度量、排版与效果
├── themes/
│   ├── glass-light/theme.json
│   ├── glass-dark/theme.json
│   ├── warm-glass/theme.json
│   ├── nature-glass/theme.json
│   └── nature-organic/theme.json
├── prisma/
│   ├── schema.prisma                 云端 PostgreSQL 目标模型
│   └── migrations/                   V0.5 经评审的版本化迁移
├── docs/
│   ├── 00-product/{PRD,PRODUCT-DECISIONS}.md    产品决策、首期取舍与 FR
│   ├── 01-design/
│   │   ├── DESIGN-SYSTEM.md
│   │   ├── PAGE-SPECIFICATIONS.md
│   │   ├── THEME-UPGRADE.md
│   │   ├── organic/                  Nature Organic 设计令牌与静态原型
│   │   └── PROTOTYPE.html
│   ├── 02-architecture/SYSTEM-ARCHITECTURE.md
│   ├── 03-database/{ER-DIAGRAM,MIGRATION-DESIGN}.md
│   ├── 04-api/README.md
│   ├── 05-development/
│   │   ├── REPOSITORY-LAYOUT.md
│   │   ├── DEVELOPMENT-ROADMAP.md
│   │   ├── NEXT-STAGE.md             下一阶段开发计划
│   │   ├── DEV-012-PLAN.md           统一学习任务与五层树
│   │   └── issues/DEV-xxx.md          一项一份，可复制到 GitHub
│   ├── 06-testing/TEST-PLAN.md
│   ├── 07-deployment/README.md
│   ├── 08-contributing/README.md
│   └── 09-decisions/                   ADR-001 至 ADR-003
├── scripts/                          本地开发与校验工具预留
├── tests/{unit,integration,e2e,fixtures}/
├── .env.example
├── .gitignore
├── AGENTS.md
├── README.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
├── CHANGELOG.md
├── package.json                      私有 workspace 根清单
└── pnpm-workspace.yaml               仅匹配 apps/* 和 packages/*
```

## 实施阶段的落点

以下为分期路径。LF-00 已落地，当前 Web 组合根位于 apps/web/src/workspace.ts，首页为 HomePage.vue，类别管理由 CategoryLibrary.vue 承担，项目详情、计时和全局记录分别由 ProjectDetail.vue、FocusPage.vue、Timeline.vue 承担。真实浏览器专项验收位于 tests/browser 和 tests/e2e。后续模块按对应工作单创建。

| 何时 | 目标文件或目录 | 内容与职责 |
| --- | --- | --- |
| LF-00 工程初始化 | pnpm-lock.yaml、tsconfig.base.json、eslint.config.js、.github/workflows/ci.yml | 锁定工具版本；检查类型、格式和实际已实现的测试 |
| LF-00 Web | apps/web/package.json、index.html、vite.config.ts、src/{main.ts,router,features,components,adapters} | 组合根装配端口，页面按首页、项目、详情、专注组织 |
| LF-01 至 LF-06 | 启用的 packages 下的 package.json 与 src/，tests 下的夹具、集成与端到端用例 | 每个包只暴露业务所需的公开接口；测试与 PRD-FR/DEV 可互查 |
| LF-07 路线导入 | packages/schemas/src/learning-plan/、docs/04-api/AI-PLAN-SCHEMA.md | 版本化 JSON、有效和失败样例、解析与映射说明 |
| LF-08 私测云端 | apps/api/package.json、src/modules/{auth,workspaces,learning,sync}、prisma.config.ts、prisma/migrations/<版本>/migration.sql | API、OpenAPI、数据库约束与同步演练。生成的 Prisma 客户端在 apps/api/src/generated/prisma/ |
| LF-09 发布 | LICENSE、部署说明、经验证的 Docker 配置与发布工作流 | 维护者确认许可证、私密安全渠道、镜像版本和恢复流程后提交；原讨论提出 Apache-2.0 作为评审候选 |
| V2.0 客户端 | apps/android/ 与 apps/miniapp/ 的项目清单、平台配置和入口 | 复用核心与协议，分别实现平台存储、导航和通知 |

包依赖与事务边界见[系统架构](../02-architecture/SYSTEM-ARCHITECTURE.md)，规划与当前实际落盘路径有变化时同时维护本文件和[路线图](DEVELOPMENT-ROADMAP.md)。
