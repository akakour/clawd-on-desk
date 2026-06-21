## ADDED Requirements

### Requirement: 文本指令接收与解析
飞书适配器 SHALL 监听飞书 `im.message.receive_v1` 事件并规范化为通用文本消息事件；远程指令模块 SHALL 解析白名单用户发送的文本指令并通过通用消息对接层回推执行结果。

#### Scenario: 解析文本消息
- **WHEN** 系统收到飞书消息事件
- **THEN** 系统 MUST 从 `data.event.message.content` 解析 JSON 内容，并从 `content.text` 读取文本指令

#### Scenario: 提取发送人 OpenID
- **WHEN** 系统收到飞书消息事件
- **THEN** 系统 MUST 从 `data.event.message.sender.sender_id.open_id` 提取发送人 OpenID 用于白名单校验

#### Scenario: 非白名单指令
- **WHEN** 非白名单用户发送文本指令
- **THEN** 系统 MUST 拒绝执行该指令，并返回无权限提示或记录告警

### Requirement: 查询类指令
系统 SHALL 支持低风险查询指令，用于远程查看 Clawd 和 AI 任务状态。

#### Scenario: status 指令
- **WHEN** 白名单用户发送 `status`
- **THEN** 系统返回当前 AI 运行状态、待审批任务数量和运行时长

#### Scenario: log 指令
- **WHEN** 白名单用户发送 `log`
- **THEN** 系统返回最近 10 行 AI 执行日志摘要

### Requirement: 客户端控制指令
系统 SHALL 支持白名单用户通过飞书文本指令控制 Clawd 客户端的非高危行为。

#### Scenario: 显示隐藏桌宠
- **WHEN** 白名单用户发送 `show` 或 `hide`
- **THEN** 系统显示或隐藏桌宠窗口，并返回执行结果

#### Scenario: 休眠唤醒桌宠
- **WHEN** 白名单用户发送 `sleep` 或 `wake`
- **THEN** 系统切换桌宠休眠状态，并返回执行结果

#### Scenario: 重启监听服务
- **WHEN** 白名单用户发送 `restart`
- **THEN** 系统重启 Clawd AI 监听服务，并返回执行结果

### Requirement: 高危指令二次确认
系统 SHALL 对 `stop`、`approveall`、`denyall` 等高危指令执行二次确认，且受高危指令总开关控制。

#### Scenario: 高危指令被禁用
- **WHEN** 高危指令总开关关闭且用户发送 `stop`、`approveall` 或 `denyall`
- **THEN** 系统不执行指令，并返回高危指令已禁用提示

#### Scenario: 发起二次确认
- **WHEN** 高危指令总开关开启且白名单用户发送高危指令
- **THEN** 系统回复确认卡片，提示该操作不可撤销，并等待用户确认

#### Scenario: 确认后执行
- **WHEN** 发起高危指令的白名单用户在 3 分钟内点击确认执行
- **THEN** 系统执行对应高危操作，并将结果回推飞书

#### Scenario: 确认超时
- **WHEN** 高危指令确认卡片在 3 分钟内未被确认
- **THEN** 系统取消该指令，不执行任何高危操作，并更新或发送取消提示
