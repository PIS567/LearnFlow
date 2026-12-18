# DEV-034 · 主题兼容升级方案

2026-12-16 · PD-017 已实施。应用注册[正式令牌](../../themes/nature-organic/theme.json)，新建安装时写入 defaultGeneration = 1，升级不向旧行补写该值。

## 升级前观察与实施依据

| 现有读写方 | 观察与实施建议 |
| --- | --- |
| [基础令牌](../../packages/ui-tokens/tokens.json)、[注册器](../../packages/theme-engine/src/index.ts) | JSON 中 defaultSkin 和 fallbackSkin 均为 glass-light，代码 defaults 另取 light.id。注册器校验 version 1、唯一 ID 及两套同键值。建议以令牌配置为默认值唯一来源，分离缺省、新旧代际与故障回退，保留 glass-light 作为安全回退。 |
| [Web 启动](../../apps/web/src/main.ts)、[外观适配器](../../apps/web/src/theme.ts) | 挂载前 initTheme 读本源 localStorage 的 learnflow.appearance.v1。无键直接返回默认，未知皮肤也走 defaults，系统变化只重新应用 CSS 变量。saveTheme 先预览再写，失败可重试。只改 defaults 会混淆新老用户和无效数据。 |
| [选择器](../../apps/web/src/ThemeDialog.vue)、[样式](../../apps/web/src/style.css) | 注册表循环生成皮肤，明暗独立，切换一项保留另一项。保留两个单选组、键盘与失败重试。按皮肤限制自然装饰、实心表面和柔影，避免改变旧皮肤。实际颜色来自根变量，覆盖已打开弹层和图表。 |
| [测试](../../tests/unit/themes.test.ts)、[令牌测试](../../tests/unit/tokens.test.ts)、[壳测试](../../tests/e2e/shell.spec.ts) | 现断言总数 4、默认 Glass Light、未知或损坏回退与 Warm Glass 持久化。改为逐 ID 验证旧集合、新默认、独立回退及系统模式，保留错误断言。 |
| [安装身份](../../packages/storage/src/dexie.ts)、[云端模型](../../prisma/schema.prisma) | 偏好不进入学习备份。当前云端 themeId 默认 glass-light，V0.1 不读取，DEV-024 前复核缺省来源，不能以云端缺省覆盖本机选择。 |

## 解析次序与升级演练

采用[样稿配置](organic/theme.json)对应的独立的第五种皮肤，保留 glass-light、glass-dark、warm-glass、nature-glass 的 ID 和顺序。Nature Organic Dark 是 nature-organic + dark，提供具名入口。首开采用 nature-organic + system，系统深色解析为 Dark，无法探测时用 light。

| 输入或故障 | 有效外观 | 写入与恢复 |
| --- | --- | --- |
| 已保存可用的 skin 和 appearance | 始终以用户选择为准，包括显式选旧默认 | 初始化、升级、系统变化、恢复备份都零次写偏好。system 仅更新当前调色板 |
| 无键且首次新建本机身份 | Nature Organic，按新默认解析 | 在创建 installation 的同一事务记录独立默认代际，后续重开仍按该代际取默认，不伪造用户选择 |
| 无键，有历史安装且缺代际 | 旧缺省 Glass Light / system | 不补写个人偏好。新代际标识与偏好分开，旧安装保持原样 |
| 无键，身份尚未判明 | 暂用 Glass Light / system | 由组合根取得安装结果，复核最新偏好后再显示内容，避免异步初始化覆盖手动选择。失败可重试，不清库 |
| 未知 skin、坏 JSON、失效配置、读被拒绝 | 暂用安全皮肤，能解析的明暗予以保留，否则用 system | 显示临时回退及重试，保留原始值。主题重新可用时可恢复 |
| 用户主动切换，写入失败 | 当前页预览继续 | 保留本机最后已保存值，失败说明只预览，允许重试。成功写回 v1 后才宣布已保存 |

多标签以最新成功写入为准，监听变更时重新读取且不反写。旧版本遇到未知 ID 可能临时回退，关闭旧页再重开新壳，禁止启动时批量重写。离线资源按同一发布版本缓存。若回滚应用，保留原始 key、安装信息和业务库。DEV-034 需验证新建后第二次启动、旧用户从未选择、四种旧皮肤 × 三模式、两窗口交错、损坏值恢复、拒绝读写与升级中断。若安装元数据需迁移，先准备旧样本并验证事务回滚，不能因视觉升级丢失学习数据。
