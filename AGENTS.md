# LearnFlow 协作约定

LearnFlow 是一个精简的纯前端、本地优先学习追踪工具（单包 Vue 3 + TypeScript + Vite + Dexie）。

## 开发原则

1. **保持简单**：优先解决真实学习记录与专注场景，避免过度抽象、无用户的过早优化、多租户或后端占位代码。
2. **纯计算与存储分离**：指标聚合、统计、AI JSON 解析等纯函数放在 `src/domain.ts` 和 `src/ai-plan.ts`；IndexedDB 读写集中在 `src/db.ts`。
3. **语义独立**：主进度指标（页数/章节/分数等）、累计专注时长、掌握度自评三者独立展示与计算，专注时长不得自动折算为掌握度。休息时间不计入专注统计。
4. **本地优先**：不依赖账号、后端服务或外部 API Key；所有学习数据通过 Dexie 保存在浏览器本地，并支持 JSON 导出/恢复。
5. **UI 与无障碍**：复用 `src/themes/` 里的语义色彩变量与 `GlassModal.vue`，保持桌面与 390px 窄屏可用。

## 常用验证

修改代码后运行：

```sh
pnpm format
pnpm check
pnpm build
pnpm test:e2e
```

不要跳过失败测试或留下未使用的依赖和死代码。重大用户可见变化同步记入 `CHANGELOG.md`。
