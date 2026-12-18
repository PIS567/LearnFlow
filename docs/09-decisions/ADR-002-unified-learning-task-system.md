# ADR-002 · 统一学习任务与实际执行

2026-12-14 · 项目维护者 · 采用 · 依据 [2026-12-14 版 PD-001 至 PD-014](../00-product/PRODUCT-DECISIONS.md)（原 013、014 现归 PD-016）。无被替代 ADR。

## 问题与取舍

如果普通与周期任务分表，两套树和关联会让会话、指标与日志都要辨认目标类型。按建议日复制任务会把未学习日误记为欠账。把整次学习复制给每个任务又会放大总时长。因此保留一棵邻接树，在定义之外记录实际执行、活动和时间分配。代价是写入要跨表校验，历史查询需要按稳定 ID 关联。

## 领域契约

所有实体在私人空间内用稳定 UUID，修改校验 version。日期按业务日，时刻按 UTC 毫秒，持续时间按整数秒。目标关系见[实体图](../03-database/ER-DIAGRAM.md)。

| 实体 | 字段、生命周期与约束 |
| --- | --- |
| LearningTask | id、projectId、parentId、title、description、nodeType（STAGE/TASK/MILESTONE）、executionMode（ONCE/RECURRING）、completionMode（MANUAL/METRIC/CHECKLIST/PARENT_CONFIRMATION）、status、priority、estimatedMinutes、dueAt、sortOrder、completionCriteria、version。保留 weight、completedAt、archivedAt、deletedAt。父子同项目，前置边独立。 |
| RecurrenceRule | id、taskId、period（DAY/WEEK/MONTH/INTERVAL）、intervalDays、targetCount 正整数、suggestedDates、startDate、endDate 可空、timeZone、state（ACTIVE/PAUSED）、pausedAt、resumedAt、version。每次改规则保留旧修订与生效边界，历史按当时规则及当地日界统计。 |
| TaskOccurrence | id、taskId、projectId、ruleVersion、periodStart、history。ONCE 至多一个执行实例，按顺序追加每轮完成时刻、完成模式、完成前状态和可空重开时刻。RECURRING 每次实际执行独立 ID，关联规则版本。仅计有效完成，重试去重，不预生成每日义务。 |
| LearningSession | id、projectId 可空、source（TIMER/MANUAL）、sourceSessionId 可空且计时来源唯一、startedAt、endedAt、durationSeconds。一次活动只计一次，计时结算排除暂停及休息，手填活动不伪造番茄。 |
| TaskAllocation | id、sessionId、taskId、allocatedDurationSeconds。会话与任务对唯一，同空间同项目。默认选中任务获得全部有效秒数，可替换为多行。事务内锁定会话，校验非负整数及合计不超过有效秒数，余量归项目或未分类。 |
| LearningLog | id、logDate、projectId、taskId、sessionId 可空、content、blockers、reflection、nextStep。可独立写心得，关联时核对上下文，允许一次活动零到多篇日志。 |
| TaskReview | id、taskId、occurrenceId、完成轮次、result、mastery、openQuestions、nextStep、completedAt。总结可选，按执行与轮次定位，重开不覆盖。 |
| PlanItem | id、businessDate、taskId、source（USER/SYSTEM）、state（SUGGESTED/CONFIRMED）、sortOrder、version、deletedAt。推荐批次只更新仍为建议的行，用户编辑、确认及删除优先，生成时复核版本和墓碑。 |

## 状态与演进

有可见子项时强制 PARENT_CONFIRMATION，保留叶子配置。全部直接子项 DONE 才能从 AWAITING_CONFIRMATION 确认。新增或恢复未完成子项会使已完成父项重开。无可见子项时按原叶子规则处理。指标达标只给提示，清单由用户逐项核对。详见[状态机](../05-development/DEV-012-PLAN.md)。

V0.1 在命令和导入边界拒绝重复节点下的任何子项。未来先定义父周期与子执行的对应、跨期补做和确认范围，增加可空 parentOccurrenceId 与规则版本映射，再按客户端能力开放嵌套，旧客户端只读。现有 taskId、parentId 和历史执行不重建。周期完成率取 min(实际次数 / 目标次数, 1)，额外次数取 max(实际次数 − 目标次数, 0)。

## 兼容与验证

沿用 nodes 存定义，独立 occurrences 存执行。JSON v1 严格读取，v2 携带新字段及执行集合，旧应用遇到新格式须停止。选择升级而非在开放的 completionCriteria 中隐藏版本，避免旧写方丢弃记录。旧计时单任务关联迁入默认分配时以源 ID 去重。由 DEV-012 验树、历史与恢复，DEV-017 至 019 验计时、分配、日志与总结，DEV-033 验周期。云端迁移待 DEV-024。
