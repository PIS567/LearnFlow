# 系统架构与数据流

设计基线 0.1 · 2026-12-09 · 维护角色：架构、Web 与数据负责人

## 模块

| 层 | 选型及职责 | 依赖方向 |
| --- | --- | --- |
| Web | Vue 3、TypeScript、Vite、Pinia、Vue Router；Tailwind CSS 与 shadcn-vue 对接语义令牌；图标 Lucide | 页面 → 应用用例、读模型与主题；Pinia 管视图和选择态 |
| 业务 | core 管项目、节点、计时与日志规则；progress-engine 聚合指标；schemas 用 Zod 校验 DTO、导入与备份；shared-types 容纳跨端类型 | 领域仅依赖纯类型、计算与端口，禁止引用具体 UI 与数据库 |
| 本地持久化 | storage 提供 repository 与事务边界，Web 适配器使用 Dexie + IndexedDB；保存本地身份、空间、学习实体、偏好与恢复信息 | Web 组合根将具体适配器注入用例；本地版本与服务器迁移独立演进 |
| 主题 | ui-tokens 管基础尺度；themes 管四套配色；theme-engine 解析皮肤和亮暗偏好 | 页面消费语义令牌，其他客户端可复用同一份数据 |
| 云端（V0.5） | sync-engine 管本地队列、推拉、游标与重试；NestJS 模块化单体通过 Prisma 访问 PostgreSQL | 同步客户端 → 版本化 API；禁止浏览器直接访问数据库 |
| 多平台（V2.0） | Capacitor 复用 Web 页面；微信小程序规划 uni-app 与平台存储适配器 | 共用核心、验证与协议，适配本机存储、通知和输入方式 |

## 跨平台类型与事务契约

`shared-types` 定义实体与空间 UUID、业务实体及时间单位，`schemas` 依赖它并用 Zod 检查外部输入。UTC 时刻使用精确至毫秒且以 Z 结尾的字符串，业务日期使用 YYYY-MM-DD，持续时间为非负安全整数秒。Decimal(16,4) 保留十进制字符串，版本号在内存为 bigint，在 JSON / 本地行载荷为正 int64 十进制字符串。项目 DTO 与业务实体通过 encodeProject / decodeProject 转换。

`storage` 的 ProjectStorage 端口用 workspaceId 打开事务。get/list 过滤其他空间和墓碑，put 新增时传 null，更新时传读取的版本并写入下一修订。空间不匹配返回 wrong-space，重复创建或版本陈旧返回 conflict。回调中等待各项写入，只有外层 transaction 成功才可向用户反馈。内存适配器串行提交独立副本，回调失败丢弃副本。项目仓储行另有用于查询的索引字段；业务包按仅含 ES2022 的独立配置检查。

## 本机私人空间与学习类别

Web 在 `apps/web/src/workspace.ts` 注入设备 UUID、时钟及 Dexie 适配器。页面调用 CategoryService，核心类别用例依赖纯类型、校验与事务接口。Web 运行时使用 Vue 和 Lucide，Zod 校验输入与存储载荷，Dexie 只在浏览器适配器中访问 IndexedDB。

| learnflow-local · Dexie v1 | 键与读写方 |
| --- | --- |
| installation | 固定主键 local，保存用户、设备、默认私人空间的独立 UUID 及创建时刻。本机用户是该私人空间的所有者。相同浏览器配置、相同源打开时复用绑定，清理站点数据后重新建立。 |
| categories | 主键 id，按 [workspaceId, live] 读有效行，[workspaceId, slug] 唯一。初始化从 core 复制九类模板，页面经 CategoryService 读取和修改。 |
| projects | 主键 id，按 [workspaceId, live] 读有效行。ProjectService 在同一事务中读取类别、检查版本和提交项目。 |

首次打开在覆盖三个 store 的同一读写事务内检查绑定、初始化身份与类别。重复执行按空间内置 slug 匹配，保留原 UUID。失败可重新打开或重试，成功返回前所有关联写入已经提交。日常类别和项目共享事务边界，后续启用同步时需扩展同一事务的 store 集合以包含 outbox。

类别模板独立编号为 v1，含初始任务列表及默认指标的计量方式、名称、单位。内置 slug 固定，自定义 slug 从设备 UUID 生成，改名保留标识。写入时检查空间、模板结构、名称与预期修订。空间内名称按去首尾空格、NFKC 及小写比较，内置类别只读。创建项目时通过 snapshotTemplate 取得独立副本，后续类别修改只影响新快照。

## 项目生命周期（DEV-010）

Web 组合根 `openWorkspace()` 用本机身份装配 `projects` 服务。调用方为新项目生成一次 UUID，重试复用该 ID。创建时复制所选类别的任务和指标模板到 `settings.template`。编辑保留快照，即使用户更换类别。标签随项目保存，自定义 JSON 属性保存在 `settings.attributesV1`。数据库沿用 Dexie v1。

| 操作 | 成功结果 | 可恢复情况 |
| --- | --- | --- |
| create / edit | 返回已提交的项目。默认 ACTIVE，可设置 DRAFT、ACTIVE、PAUSED、COMPLETED。编辑仅合并所给字段，日期按合并后的完整区间校验。 | 输入错误通过 issues[].path 指向 title、targetDate 等字段。missing-category 指向 categoryId，请重新选择本空间类别。conflict 时回读最新版本再提交。 |
| list / get / readContents | 默认列表显示未归档项目；传 ARCHIVED 可查归档列表。按 ID 可查归档详情和历史。关联读在同一事务内先定位父项目，读方以该项目 ID 查询子项。 | 当前空间查不到有效项目时 get / readContents 返回 undefined，后者跳过关联查询。 |
| archive / restore | 归档在同一次写入中保存原状态，恢复时取回；项目 UUID、模板和历史归属保留。 | 归档项目编辑返回 archived，恢复活动项目返回 not-archived。旧归档记录缺少有效原状态时返回 restore-status-required，调用方可显式指定恢复状态。 |
| remove | 取消返回 cancelled。明确确认后保留完整项目，写入 deletedAt、updatedAt 与下一修订，返回 deleted。读模型隐藏项目及其内容。重复确认返回 absent。 | 删除时版本已变化则返回 conflict，重新读取并确认。写入失败可用原版本重试。 |

任务、指标与日志的独立存储分别随对应工作单接入；这些读方应沿用上述父项目可见性检查。独立学习日志按其自身归属查询。

DEV-011 项目页经 Web 组合根调用 ProjectService。`list("all")` 在一次事务内读取含归档项目的可见集合，排除墓碑和其他空间；默认 list() 延续仅含未归档项目的语义。页面在该集合上进行名称搜索、组合筛选、排序和视图切换。当前暂无学习会话，最近学习排序按创建时间降序及稳定 ID 回退。详情用 get(id) 读取持久化项目。每次打开创建表单分配一个 UUID，事务失败重试沿用同一 ID。

## 一条阅读记录如何到达首页

1. 用户在详情中选择「新增页数」并输入 20。界面提交项目 ID、指标 ID、稳定的事件 ID、发生时间和数值；业务层校验空间、指标输入模式、单位与项目状态。
2. 存储层在一个本地事务中写入事件。页面在事务成功后显示已保存，失败时保留输入。首期只表述「已保存到本机」。同步启用后，在同一事务附上待传的变更。
3. 读模型对有效事件按指标聚合；阅读页数更新，专注时长与自评分数分别保留。首页和详情共用这一聚合结果。重试复用事件 ID。
4. 云阶段的服务端按认证身份核对空间，再把实体写入、版本变更、变更流和幂等结果放在同一个事务。确认回执后本地出队，冲突保留两侧内容供用户解决。技术细节见[迁移设计](../03-database/MIGRATION-DESIGN.md)。

## 离线与恢复

IndexedDB 存业务数据，页面壳、路由入口、字体等离线渲染所需静态资源由 Service Worker 版本化缓存。第一次在线安装成功后，断网直接打开已支持的路由仍能读取本地数据。升级缓存时保留可用旧壳直至新资源集齐；有活动计时时提示刷新时机。首次访问即离线且无缓存由浏览器能力决定。[PWA 离线运行机制](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation)

V0.1 初始化本地用户、设备和私人空间，不伪造邮箱或账号密码。云阶段首次绑定需要用户确认导入目标账号与空间，保留业务 UUID 及关系；先拉取并比对同 ID 记录与当前成员权限。失败保留本地原始空间与备份。如果目标空间已有学习数据，应预览新增、重复与冲突后再执行。

记录时间使用 UTC 时刻，日志日期为用户输入的日历日。日统计的时区来自当前用户偏好或设备时区；跨午夜的专注按实际有效区间切分，暂停与休息剔除。用时间戳计算计时；UI 每秒刷新不构成学习记录。设备时钟异常时保留原始时刻，要求核对，避免写入负时长。

## 演进约束

先交付离线可走通的一个学习周期，后端目录在 V0.1 仅承担工程边界。云端的 Prisma 模型在本次先确立约束，可在 V0.5 评审后落地。使用 Vitest 测纯函数、Playwright 验跨页与离线恢复；服务端契约由 OpenAPI 描述。容器部署、云账号、AI API 与移动客户端均有独立里程碑。

## 本机备份服务 · DEV-008

Web 数据管理对话框负责读写用户选择的文件，调用 core 的 BackupService。schemas 校验传输格式与关系，BackupStorage 端口由 Dexie 实现。具体规则见[本机升级和 JSON 备份](../03-database/MIGRATION-DESIGN.md)。

| 操作 | 成功 | 可恢复错误 |
| --- | --- | --- |
| exportJson | 同一只读事务的一致快照 JSON 字符串 | 本地行与索引不一致、读库失败时停止下载，保留数据后检查原库 |
| preview | 返回目标、导出时刻、计数、重复标志和确认操作，取消即丢弃 | 数据位置、格式版本或目标冲突提示，改选文件或空白配置 |
| confirm | 事务完成后返回，完全相同则跳过 | 目标改变时重新预览，写入失败检查空间再重试 |
