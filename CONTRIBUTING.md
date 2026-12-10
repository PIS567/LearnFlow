# 贡献指南

在[路线图](docs/05-development/DEVELOPMENT-ROADMAP.md)选择一个依赖已满足的 Issue。用 DEV 编号和 PRD-FR 编号标识问题与变更。准备用于远程跟踪时，直接复制对应 Markdown 到 GitHub，保留 DEV 编号，记录 GitHub 分配的 #号。

按 [AGENTS.md](AGENTS.md)核对模块边界与验证方法，在独立分支修改。按 [README](README.md) 安装固定版本的 Node 和 pnpm。从仓库根执行 `pnpm check` 与 `pnpm build`，再逐条执行工作单的验收用例。新增依赖写明用途、锁定精确版本并一同提交 pnpm-lock.yaml。在 PR 中记录验证环境、运行结果和剩余风险。

设计阶段可通过复核原型、用例、约束或错误恢复情景参与。讨论案例时使用虚构的项目、日志与设备。社区协作见[行为准则](CODE_OF_CONDUCT.md)。

涉及浏览器、持久化或离线缓存时运行 `pnpm test:e2e`。首次运行先按 README 安装 Chromium。测试会自行启动 4371 端口的生产预览与 4372 端口的浏览器契约页，并创建隔离的浏览器配置。日常调试也可以设置 `LEARNFLOW_BROWSER_CHANNEL=chrome` 使用本机 Chrome；CI 使用 Playwright 锁定的浏览器。
