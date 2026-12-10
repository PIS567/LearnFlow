# 贡献指南

在[路线图](docs/05-development/DEVELOPMENT-ROADMAP.md)选择一个依赖已满足的 Issue。用 DEV 编号和 PRD-FR 编号标识问题与变更。准备用于远程跟踪时，直接复制对应 Markdown 到 GitHub，保留 DEV 编号，记录 GitHub 分配的 #号。

按 [AGENTS.md](AGENTS.md)核对模块边界与验证方法，在独立分支修改。按 [README](README.md) 安装固定版本的 Node 和 pnpm。从仓库根执行 `pnpm check` 与 `pnpm build`，再逐条执行工作单的验收用例。新增依赖写明用途、锁定精确版本并一同提交 pnpm-lock.yaml。在 PR 中记录验证环境、运行结果和剩余风险。

设计阶段可通过复核原型、用例、约束或错误恢复情景参与。讨论案例时使用虚构的项目、日志与设备。社区协作见[行为准则](CODE_OF_CONDUCT.md)。
