# 贡献指南

在[路线图](docs/05-development/DEVELOPMENT-ROADMAP.md)选择一个依赖已满足的 Issue。用 DEV 编号和 PRD-FR 编号标识问题与变更。准备用于远程跟踪时，直接复制对应 Markdown 到 GitHub，保留 DEV 编号，记录 GitHub 分配的 #号。

按 [AGENTS.md](AGENTS.md)核对模块边界与验证方法，在独立分支修改。提交前逐条执行 Issue 的验收用例；实现与规范存在差异时一同修订。在 PR 中记录验证环境、运行结果和剩余风险。工程初始化后，实际安装与运行命令由初始化工作单补充到 README。

设计阶段可通过复核原型、用例、约束或错误恢复情景参与。讨论案例时使用虚构的项目、日志与设备。社区协作见[行为准则](CODE_OF_CONDUCT.md)。
