## ADDED Requirements

### Requirement: 本地 Broker 消息控制面
系统 SHALL 提供 Local Broker 作为独立部署组件，统一承载本机消息对接层、审批任务池、平台连接、发送队列和事件分发能力。

#### Scenario: 首次启动自动拉起 Broker
- **WHEN** 用户首次启动 `clawd-on-desk` 且本机没有运行中的 Broker
- **THEN** 桌面主进程 MUST 自动拉起 Local Broker，并在健康检查通过后连接使用

#### Scenario: 连接已有 Broker
- **WHEN** 本机已有健康运行的 Local Broker
- **THEN** 新启动的 `clawd-on-desk`、Claude Hook 或 agent 会话 MUST 连接已有 Broker，不得重复创建消息平台长连接

#### Scenario: Broker 单例保护
- **WHEN** Broker 启动
- **THEN** 系统 MUST 通过端口锁、文件锁或操作系统互斥锁确保同一用户上下文下仅存在一个有效 Broker 实例

#### Scenario: Broker 本机访问边界
- **WHEN** Hook、桌面 UI 或 agent 运行时调用 Broker API
- **THEN** Broker MUST 仅接受本机环回地址、Unix Domain Socket、Named Pipe 或等价本机 IPC 调用，并通过本机访问令牌、文件权限或等价机制限制非授权调用方

### Requirement: 通用消息平台适配器接口
系统 SHALL 提供平台无关的消息平台适配器接口，使审批、通知、文本指令和配置模块不直接依赖具体机器人平台 SDK。

#### Scenario: 注册平台适配器
- **WHEN** Broker 启动并加载消息对接层
- **THEN** 系统能够注册一个或多个平台适配器，每个适配器声明平台标识、能力集、启动、停止、发送消息、发送审批卡片、更新消息、连接测试和事件订阅接口

#### Scenario: 业务模块不直接调用平台 SDK
- **WHEN** 权限审批、状态通知或远程指令模块需要发送消息或处理事件
- **THEN** 这些模块 MUST 通过通用消息对接层调用平台能力，不得直接依赖飞书、钉钉或企业微信 SDK

#### Scenario: MVP1 启用飞书适配器
- **WHEN** MVP1 实现消息平台能力
- **THEN** 系统 MUST 至少提供飞书适配器，并通过通用消息对接层对外暴露审批、通知和指令能力

### Requirement: 统一消息模型
系统 SHALL 定义平台无关的统一消息模型，用于表达文本消息、状态通知、审批卡片、确认卡片和消息更新请求。

#### Scenario: 发送文本或状态通知
- **WHEN** 业务模块发送普通通知
- **THEN** 系统 MUST 将业务通知转换为统一消息模型，再由目标平台适配器转换为平台私有消息结构

#### Scenario: 发送审批卡片
- **WHEN** 权限审批模块发送远程审批请求
- **THEN** 系统 MUST 使用统一审批卡片模型描述标题、项目路径、操作详情、风险等级、超时时间、按钮动作和 requestId

#### Scenario: 更新审批消息
- **WHEN** 审批任务已完成且平台支持消息更新
- **THEN** 系统 MUST 使用统一消息更新模型描述目标消息、处理结果、操作人和处理时间，再交由平台适配器执行平台私有更新

### Requirement: 统一事件模型
系统 SHALL 将平台私有回调事件规范化为统一事件模型后再进入审批、通知或指令业务逻辑。

#### Scenario: 按钮点击事件规范化
- **WHEN** 平台适配器收到互动卡片按钮点击事件
- **THEN** 适配器 MUST 输出统一事件，包含 platform、eventType、requestId、action、operatorId、rawEvent 和 receiveTime

#### Scenario: 文本消息事件规范化
- **WHEN** 平台适配器收到文本消息事件
- **THEN** 适配器 MUST 输出统一事件，包含 platform、eventType、text、operatorId、chatId、rawEvent 和 receiveTime

#### Scenario: 平台私有字段隔离
- **WHEN** 审批任务池或远程指令模块处理平台事件
- **THEN** 业务模块 MUST 使用统一事件字段，不得读取飞书 OpenID 路径、钉钉 senderId 路径或企业微信 userId 路径等平台私有结构

### Requirement: 平台能力探测与降级
系统 SHALL 要求每个平台适配器声明能力集，并根据能力集决定是否允许审批、通知、文本指令和消息更新。

#### Scenario: 支持互动审批的平台
- **WHEN** 适配器声明 `supportsInteractiveCard=true` 且 `supportsCardCallback=true`
- **THEN** 系统可通过该平台发送远程审批卡片并接收审批结果

#### Scenario: 单向通知平台
- **WHEN** 适配器仅声明 `supportsWebhookNotify=true` 但不支持卡片回调
- **THEN** 系统 MUST 只通过该平台发送通知，不得将其作为远程审批来源

#### Scenario: 不支持消息更新的平台
- **WHEN** 审批完成但目标平台不支持消息更新
- **THEN** 系统 MUST 降级为发送一条审批结果通知，而不是尝试置灰原卡片

### Requirement: 多平台扩展边界
系统 SHALL 允许后续通过新增适配器接入钉钉机器人、企业微信等平台，而不改动审批任务池和 Claude 权限 Hook 核心流程。

#### Scenario: 新增平台适配器
- **WHEN** 后续新增钉钉或企业微信适配器
- **THEN** 实现方只需实现通用适配器接口和平台私有事件转换，不应修改审批任务池的状态机或 Claude Hook 的审批等待逻辑

#### Scenario: 多平台配置隔离
- **WHEN** 系统同时存在多个平台配置
- **THEN** 各平台的凭据、接收对象、白名单标识和能力开关 MUST 相互隔离，并通过统一消息层聚合展示连接状态

#### Scenario: 同机多会话共享消息控制面
- **WHEN** 同一台设备上同时运行多个 Claude/agent 会话
- **THEN** 这些会话 MUST 通过 Local Broker 共享同一消息对接层实例、审批任务池和平台事件入口
