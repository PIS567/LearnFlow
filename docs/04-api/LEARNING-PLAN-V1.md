# 外部学习路线 learning-plan-v1

项目页「导入学习路线」提供离线提示词、可读示例和可下载 JSON Schema。填入目标、基础、周期和每周时间后可复制提示词。用户自行选择外部工具及提供给它的内容。应用导入在本机进行。

| 字段 | 格式 |
| --- | --- |
| format | 固定为 learning-plan-v1 |
| project | title 必填；goal、description、startDate、targetDate 可省略或为 null。业务日期为 YYYY-MM-DD |
| tasks | 1–300 个，key 为唯一的 1–48 位 ASCII 字母、数字、下划线或短横线。parent 缺省为根，指定时引用同文件 key。title 必填，kind 为 STAGE、TASK 或 MILESTONE，缺省为 TASK。minutes 预计分钟，dueAt 为毫秒精度的 UTC 时刻 |
| metrics | 最多 20 个，名称唯一，最多一个主指标。targetValue 是十进制字符串或 null。单位、类型、角色、来源和聚合方式沿用项目指标规则 |
| dependencies | 最多 1000 条。task 依赖 requires，两者均引用 tasks 中的 key |

有效示例可在应用中载入，也可查看 [sampleRoute](../../packages/schemas/src/learning-plan.ts)。粘贴文本上限 200,000 个字符。文件须为 UTF-8 JSON。未知版本、多余属性、缺失引用、循环、超过五层、非法聚合、重复任务键或指标名会阻止确认。JSON Schema 验证形状，在应用预览中进一步验证图关系和指标规则。

预览期间可在路线 JSON 中修订项目名称、阶段、任务、指标和依赖，重新验证后选择本机学习类别。确认成功后进入项目路线，新项目、节点、指标、依赖和回执一起保存。再次打开相同路线时显示已有项目。校验失败保留输入，保存失败可用原预览重试。回执含原始路线文本，随 JSON 备份携带。
