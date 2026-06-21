## ADDED Requirements

### Requirement: AI 状态飞书通知
系统 SHALL 根据用户配置，通过通用消息对接层将 AI 任务状态事件推送到目标消息平台；MVP1 目标平台为飞书私聊或群聊。

#### Scenario: 推送任务开始
- **WHEN** AI 任务启动且 `agent_start` 在推送事件配置中启用
- **THEN** 系统向配置的飞书接收对象发送任务开始通知

#### Scenario: 推送任务完成
- **WHEN** AI 任务成功完成且 `agent_finish` 在推送事件配置中启用
- **THEN** 系统发送成功通知，内容包含任务结果摘要和执行耗时

#### Scenario: 推送任务错误
- **WHEN** AI 任务运行报错且 `agent_error` 在推送事件配置中启用
- **THEN** 系统发送错误通知，内容包含精简错误摘要或堆栈信息

### Requirement: 消息模板
系统 SHALL 为不同通知类型渲染不同的飞书消息模板，以便用户快速识别状态和风险。

#### Scenario: 成功模板
- **WHEN** 系统发送成功类通知
- **THEN** 通知内容 MUST 使用绿色或成功语义标识，并包含执行耗时和修改摘要字段

#### Scenario: 告警模板
- **WHEN** 系统发送错误、超时、非法操作或审批队列异常通知
- **THEN** 通知内容 MUST 使用红色或告警语义标识，并包含失败原因或处理建议

#### Scenario: 权限申请模板
- **WHEN** 系统发送权限申请通知
- **THEN** 通知内容 MUST 展示项目路径、操作类型、文件路径或命令摘要、风险等级和超时信息

### Requirement: 异步发送队列
系统 SHALL 使用异步队列发送飞书通知，通知失败不得阻塞 Claude 权限 Hook、AI 执行流程或桌宠 UI。

#### Scenario: 发送失败重试
- **WHEN** 飞书通知发送因网络或接口错误失败
- **THEN** 系统最多重试 3 次，并在最终失败后记录日志

#### Scenario: 通知限流
- **WHEN** 通知产生频率超过 1 分钟 10 条
- **THEN** 系统 MUST 限流或合并低优先级通知，避免触发飞书 API 限制

#### Scenario: 主流程不被阻塞
- **WHEN** 飞书通知正在重试或排队
- **THEN** Claude 审批流程和桌面 UI MUST 继续运行

### Requirement: Webhook 单向通知降级
系统 SHALL 支持普通群 Webhook 作为单向消息通知降级通道，但不得将其用于远程审批。

#### Scenario: Webhook 推送通知
- **WHEN** 用户配置 Webhook 地址并启用 Webhook 通知
- **THEN** 系统可通过 Webhook 发送 AI 状态通知

#### Scenario: Webhook 不支持审批
- **WHEN** 权限申请需要远程审批但只有 Webhook 通道可用
- **THEN** 系统 MUST 不发送可交互审批能力承诺，并保留本地弹窗审批作为实际审批路径

#### Scenario: Webhook 测试
- **WHEN** 用户点击 Webhook 测试推送
- **THEN** 系统发送测试消息并展示成功或失败原因
