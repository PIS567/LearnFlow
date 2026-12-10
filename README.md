# LearnFlow

LearnFlow 帮助个人和家庭成员记录各自的学习进度。一页书、一次口语练习、一章课程都可以用自己的单位衡量。第一版面向浏览器，在本机完成建项目、定任务、记进度、专注学习和复盘。

**当前交付为开发设计基线，2026-12-09，待评审。** 可以直接阅读 Markdown、在浏览器打开静态原型、检查设计令牌和云端数据模型。应用启动、安装部署和云服务将随对应里程碑交付。

## 六项交付

| 从这里开始 | 用途 |
| --- | --- |
| [GitHub 仓库结构](docs/05-development/REPOSITORY-LAYOUT.md) | 已建路径、预留模块、将来生成的文件，以及目录间依赖 |
| [AGENTS.md](AGENTS.md) | AI 编程工具在本仓库选任务、修改契约、测试和提交前的约束 |
| [Prisma Schema](prisma/schema.prisma) · [实体关系图](docs/03-database/ER-DIAGRAM.md) · [迁移设计](docs/03-database/MIGRATION-DESIGN.md) | PostgreSQL 目标模型、Prisma 以外的约束、分批上线与恢复 |
| [Glass 规范](docs/01-design/DESIGN-SYSTEM.md) · [令牌](packages/ui-tokens/tokens.json) · [主题](themes/) | 组件状态、可读性、布局以及四套皮肤 |
| [四页交互规格](docs/01-design/PAGE-SPECIFICATIONS.md) · [打开静态原型](docs/01-design/PROTOTYPE.html) | 评审首页、学习项目、项目详情和番茄钟的桌面与移动布局 |
| [开发路线与 Issue 索引](docs/05-development/DEVELOPMENT-ROADMAP.md) · [逐项 Issue](docs/05-development/issues/) | V0.1 可排期的工作单，以及后续版本的依赖与验收条件 |

## 产品评审

先看[产品建议与验收场景](docs/00-product/PRD.md)，再用四页原型走一次「建阅读项目 → 增加 20 页 → 专注学习 → 再打开首页」。如果家人需要你在旁解释进度如何填写，优先调整指标名称、单位和操作入口。架构设计见[模块与数据流](docs/02-architecture/SYSTEM-ARCHITECTURE.md)，交付标准见[测试计划](docs/06-testing/TEST-PLAN.md)。

## 仓库维护

需求沿用分享对话中的 FR 编号，工作单用 DEV 编号。贡献过程见[贡献指南](CONTRIBUTING.md)，重要取舍记入[架构决策](docs/09-decisions/README.md)。公开发布前由维护者确认开源许可并补入 LICENSE，当前仓库尚未选定授权条款。

产品依据为 2026-12-09 核对的[《完善学习系统开发计划》分享对话](https://chatgpt.com/share/6b1901a9-2560-83ec-93b0-b0902abbe708)。
