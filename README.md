# LearnFlow

LearnFlow 是面向个人的学习操作系统，帮助每位用户记录自己的学习进度。一页书、一次口语练习、一章课程都可以用自己的单位衡量。第一版面向浏览器，在本机完成建项目、定任务、记进度、专注学习和复盘。

**当前可在手机和桌面管理本机学习项目和五层任务树。** 首页提供九种学习类别和自定义模板。在「项目」中新建目标，保存后进入项目详情。通过搜索、类别和状态筛选查找项目，在「更多操作」中编辑、归档、恢复或确认删除。归档项目可通过「筛选 → 已归档」找回。外观设置提供四套皮肤和系统明暗模式。

验证离线时，先在线打开生产预览，等页面受根作用域 Service Worker 控制，再关闭所有页面、断网并从同一源直接打开 `/projects`。在项目详情「学习任务」添加阶段、任务或里程碑，通过「详情与操作」添加子任务、移动、编辑、归档或删除。可见子项全部完成后，逐层确认父任务。重开会保留历史。重复任务当前仅保存叶子定义，周期执行见 [DEV-033](docs/05-development/issues/DEV-033.md)。详见[路线图](docs/05-development/DEVELOPMENT-ROADMAP.md)。

**本机升级**　旧版数据库自动升级到 v4。旧版已完成父任务缺少确认记录，保留原时刻，按可见子任务情况转为待确认或进行中。若提示等待，请关闭同一地址下的其他 LearnFlow 页面。失败时保留网站数据，检查磁盘空间后刷新重试。

**备份与恢复**　在导航栏「数据 → 导出 JSON 备份」保存未加密的 v2 文件（仍可读取 v1），内含删除历史，请妥善保管。在新浏览器配置打开应用，进入「数据」选择文件，核对目标私人空间、时间和八类数量后确认恢复，再刷新查看。仅含初始模板的空间可恢复。相同内容不重复导入，已有不同数据时停止，不提供合并或覆盖。请勿通过清除网站数据腾空目标。

## 本地运行

安装 Node.js **26.13.1**，在 GitHub 仓库的 **Code** 菜单复制克隆地址，执行 `git clone <仓库地址>`，进入克隆目录，再运行以下命令。Windows、macOS 与 Linux 使用相同的 pnpm 脚本。

```sh
npm install --global pnpm@11.25.0
pnpm install --frozen-lockfile
pnpm dev
```

打开终端打印的本机网址（默认 `http://localhost:5173`）。Web 可直接启动，无需账号、数据库服务、环境变量或 API 密钥。在另一个终端运行检查，或先用 Ctrl+C 停止开发服务器。

```sh
pnpm check
pnpm build
pnpm preview
```

`check` 依次执行格式检查、ESLint、TypeScript/Vue 类型检查与 Vitest。生产静态文件位于 `apps/web/dist/`，`preview` 在本机提供构建结果（默认端口 4173）。要试离线重开，请在预览地址首次联网打开，待 Service Worker 完成缓存，再断网回到同一浏览器配置和地址。开发与预览的端口各有独立的 IndexedDB 空间。

浏览器测试单独运行，使用真实 Chromium 验证事务、并发初始化和离线重开。GitHub Actions 在 push 和 pull request 时冻结安装，执行检查、生产构建和浏览器测试。

```sh
pnpm exec playwright install --no-shell chromium
pnpm test:e2e
```

Linux 首次安装浏览器时可用 `pnpm exec playwright install --with-deps --no-shell chromium` 一并安装系统依赖。完整验收记录见[测试计划](docs/06-testing/TEST-PLAN.md)。

## 设计与开发索引

| 从这里开始 | 用途 |
| --- | --- |
| [GitHub 仓库结构](docs/05-development/REPOSITORY-LAYOUT.md) | 已建路径、预留模块、将来生成的文件，以及目录间依赖 |
| [AGENTS.md](AGENTS.md) | AI 编程工具在本仓库选任务、修改契约、测试和提交前的约束 |
| [Prisma Schema](prisma/schema.prisma) · [实体关系图](docs/03-database/ER-DIAGRAM.md) · [迁移设计](docs/03-database/MIGRATION-DESIGN.md) | PostgreSQL 目标模型、Prisma 以外的约束、分批上线与恢复 |
| [Glass 规范](docs/01-design/DESIGN-SYSTEM.md) · [令牌](packages/ui-tokens/tokens.json) · [主题](themes/) | 组件状态、可读性、布局以及四套皮肤 |
| [四页交互规格](docs/01-design/PAGE-SPECIFICATIONS.md) · [打开静态原型](docs/01-design/PROTOTYPE.html) | 评审首页、学习项目、项目详情和番茄钟的桌面与移动布局 |
| [开发路线与 Issue 索引](docs/05-development/DEVELOPMENT-ROADMAP.md) · [逐项 Issue](docs/05-development/issues/) | V0.1 可排期的工作单，以及后续版本的依赖与验收条件 |

## 产品评审

先看[产品决策](docs/00-product/PRODUCT-DECISIONS.md)和[产品建议与验收场景](docs/00-product/PRD.md)，再用四页原型走一次「建阅读项目 → 增加 20 页 → 专注学习 → 再打开首页」。如果家人需要你在旁解释进度如何填写，优先调整指标名称、单位和操作入口。架构设计见[模块与数据流](docs/02-architecture/SYSTEM-ARCHITECTURE.md)，交付标准见[测试计划](docs/06-testing/TEST-PLAN.md)。

## 仓库维护

需求沿用分享对话中的 FR 编号，工作单用 DEV 编号。贡献过程见[贡献指南](CONTRIBUTING.md)，重要取舍记入[架构决策](docs/09-decisions/README.md)。公开发布前由维护者确认开源许可并补入 LICENSE，当前仓库尚未选定授权条款。

产品依据为 2026-12-09 核对的[《完善学习系统开发计划》分享对话](https://chatgpt.com/share/6b1901a9-2560-83ec-93b0-b0902abbe708)。
