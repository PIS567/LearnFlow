# 学习记录的数据关系

版本 0.1 · 2026-12-09 · 维护角色：存储与 API 负责人

从一条学习记录出发查看引用与约束。下图列出领域主路径，目标模型以 [ADR-002](../09-decisions/ADR-002-unified-learning-task-system.md) 为准。旧云端草案的字段、外键和索引以 [Prisma Schema](../../prisma/schema.prisma) 为准。软删除、跨行校验与提交顺序见[迁移设计](MIGRATION-DESIGN.md)。

```mermaid
erDiagram
    USER ||--o{ WORKSPACE : owns
    USER ||--o{ WORKSPACE_MEMBER : joins
    WORKSPACE ||--o{ WORKSPACE_MEMBER : includes
    WORKSPACE ||--o{ CATEGORY : defines
    CATEGORY ||--o{ LEARNING_PROJECT : classifies
    LEARNING_PROJECT ||--o{ LEARNING_TASK : plans
    LEARNING_TASK o|--o{ LEARNING_TASK : parents
    LEARNING_TASK ||--o{ NODE_DEPENDENCY : depends
    LEARNING_TASK ||--o{ NODE_DEPENDENCY : prerequisite
    LEARNING_PROJECT ||--o{ PROGRESS_METRIC : measures
    PROGRESS_METRIC ||--o{ PROGRESS_RECORD : aggregates
    WORKSPACE ||--o{ STUDY_SESSION : records
    LEARNING_PROJECT o|--o{ STUDY_SESSION : contextualizes
    LEARNING_TASK ||--o{ RECURRENCE_RULE : versions
    LEARNING_TASK ||--o{ TASK_OCCURRENCE : executes
    RECURRENCE_RULE o|--o{ TASK_OCCURRENCE : governs
    TASK_OCCURRENCE ||--o{ TASK_REVIEW : summarizes
    LEARNING_TASK ||--o{ TASK_REVIEW : retains
    LEARNING_TASK ||--o{ PLAN_ITEM : schedules
    STUDY_SESSION o|--o| LEARNING_SESSION : settles
    WORKSPACE ||--o{ LEARNING_SESSION : owns
    LEARNING_PROJECT o|--o{ LEARNING_SESSION : records
    LEARNING_SESSION ||--o{ TASK_ALLOCATION : splits
    LEARNING_TASK ||--o{ TASK_ALLOCATION : receives
    WORKSPACE ||--o{ LEARNING_LOG : stores
    LEARNING_SESSION o|--o{ LEARNING_LOG : informs
    LEARNING_PROJECT o|--o{ LEARNING_LOG : concerns
    LEARNING_TASK o|--o{ LEARNING_LOG : references
    USER ||--o| USER_PREFERENCE : configures
    USER ||--o{ DEVICE : registers
    DEVICE ||--o{ SYNC_MUTATION : submits
    WORKSPACE ||--o{ SYNC_MUTATION : receives
    WORKSPACE ||--o{ SYNC_CHANGE : streams
```

## 模型查找表

| 业务动作 | 主要模型 | 身份、唯一性与生命周期 |
| --- | --- | --- |
| 开通私人云空间 | User、Workspace、WorkspaceMember | 所有者与 Owner 成员在同一事务建立。成员记录按空间、用户唯一；撤销成员后终止授权 |
| 添加学习类型 | Category | slug 在空间内唯一，系统模板实例化到各个空间。已使用类别的归档或替换应保留既有项目引用 |
| 创建项目 | LearningProject | 按空间定位，分类必须同空间。标签与设置归项目所有；默认列表过滤墓碑和归档状态 |
| 安排前置任务 | LearningTask（原 LearningNode）、NodeDependency | 父节点及依赖两端均限定同项目。写入前检查新连边与整棵拟移动子树；根节点层级为 1 |
| 记进度 | ProgressMetric、ProgressRecord | 项目选择主指标，保留每条事件的单位语义、发生时刻、稳定 ID 与来源；有历史后变更单位或聚合方式应另建指标或显式迁移 |
| 专注与复盘 | LearningSession、LearningLog | 两者可属于空间而暂不关联项目；有任务则锁定所属项目。日志关联计时时核对作者、项目及任务上下文。纯日志不制造计时记录 |
| 切换外观 | UserPreference | 每用户一份偏好，登录前本地持久化；偏好独立于项目和类别 |
| 同步与重试 | Device、SyncMutation、SyncChange | 设备绑定用户；重复上传凭设备和 mutationId 取回执；按空间与变更游标增量读取。写日志不包含敏感认证数据 |

## 本机与云端的对应

| V0.1 本机数据 | 云端落点与转换 | 验证 |
| --- | --- | --- |
| 本地身份、设备、私人空间，客户端分配稳定 ID | 首次绑定经过认证用户确认；替换本机作者与云账号的归属引用，保留项目、事件与会话 ID | 同一备份重放不会重复建项目或记录；账号切换不混入其他空间 |
| 类别、项目、节点、依赖、指标及事件 | 映射到同名领域对象。Decimal 通过十进制字符串交换；时间使用带时区的 UTC 表示；业务日期按 YYYY-MM-DD 传递 | 阅读累计、能力评分、节点顺序、原始时间与量纲在导出前后一致 |
| 活动计时与已结算的专注、休息记录；日志 | 使用 UTC 区间恢复活动会话，计时段落 StudySession，已结算专注生成 LearningSession，日志关联活动。多个终止请求引用同一会话 ID | 同一计时连续两次恢复只结算一次；跨日并按有效区间拆分 |
| 本地修订、同步状态、上次确认版本、待传队列、重试次数、最后错误 | 由本机仓储持有。V0.5 的回执与变更流在服务端单独存储 | 发送失败不撤销本地记录；确认回执后才出队 |
| Dexie 版本、应用偏好、JSON 备份格式号 | 三者独立于 Prisma 迁移编号。凭据与服务端账号记录排除在学习备份外 | 旧样本经版本升级恢复，未知新格式显示支持范围，现有库保持可用 |

本地升级通过 Dexie 的版本声明与 upgrade 事务迁移遗留记录。空库从最新定义初始化；发布前用真实旧版本结构的虚构夹具运行逐级升级，并比较实体数、关联及聚合结果。旧标签页阻塞升级时提示关闭或重开，保留可恢复路径。[Dexie 版本升级接口](https://dexie.org/docs/Version/Version.upgrade%28%29)

DEV-012 先实现 LearningTask 和一次性 TaskOccurrence。每个普通任务最多一个实例，重开按轮次保留历史。周期任务按实际学习产生多个实例。TaskAllocation 按活动和任务唯一，事务合计不超过活动有效时长。日志可独立存在，总结按执行轮次保留。其余新增实体为后续目标，云端命名及兼容步骤见[迁移设计](MIGRATION-DESIGN.md)。
