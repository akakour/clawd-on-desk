## ADDED Requirements

### Requirement: 飞书 WebSocket 长连接
系统 SHALL 在飞书功能启用且 AppID/AppSecret 配置有效时，由 Local Broker 通过通用消息对接层的飞书适配器建立飞书自建应用 WebSocket 长连接，用于接收卡片按钮事件和消息事件，且不得要求本机暴露公网端口或配置 HTTP 回调 URL。

#### Scenario: 建立长连接
- **WHEN** 用户保存有效的飞书 AppID/AppSecret 并启用飞书功能
- **THEN** Broker 内的飞书适配器通过 `@larksuiteoapi/node-sdk` 的 `WSClient.start({ eventDispatcher })` 建立长连接，并通过通用消息对接层将连接状态更新为在线

#### Scenario: 同机唯一长连接
- **WHEN** 同一台设备上存在多个 Claude/agent 会话或多个 `clawd-on-desk` 窗口
- **THEN** 系统 MUST 仅由 Local Broker 持有一条飞书 WebSocket 长连接，其他本地进程只能通过 Broker 提交审批请求或订阅状态

#### Scenario: 不开放入站端口
- **WHEN** 飞书远程审批功能运行
- **THEN** 系统仅主动出站连接飞书服务，不启动本地公网 HTTP 回调服务、不要求 frp/ngrok 内网穿透

#### Scenario: 长连接断开降级
- **WHEN** WebSocket 长连接断开或连接失败
- **THEN** 系统标记飞书远程审批不可用并继续保留本地弹窗审批能力

### Requirement: 审批任务池
系统 SHALL 将每个 Claude 权限申请登记到 Local Broker 的本地内存审批任务池，任务包含 requestId、进程信息、会话信息、操作详情、resolver/rejecter 或等价挂起响应句柄、超时定时器、状态、本地弹窗标识和飞书消息标识。

#### Scenario: 创建审批任务
- **WHEN** Claude 触发需要审批的权限申请
- **THEN** Hook MUST 向 Local Broker 提交申请，Broker 生成或接收唯一 requestId，保存审批任务，并让调用方阻塞等待审批结果

#### Scenario: 任务超时自动拒绝
- **WHEN** 审批任务超过配置的超时时间仍未处理
- **THEN** 系统将任务标记为 timeout，调用拒绝路径解除 Claude 阻塞，并清理任务池记录

#### Scenario: 任务池容量限制
- **WHEN** 待审批任务数量达到 50 条后又收到新的审批请求
- **THEN** 系统按照 FIFO 策略拒绝超限请求，并产生队列已满通知或日志

### Requirement: 飞书审批卡片推送
系统 SHALL 对需要远程审批的权限请求发送飞书互动卡片，卡片按钮必须携带 requestId 和 action，以便回调匹配本地审批任务。

#### Scenario: 高危请求独立推送
- **WHEN** 权限请求是文件写入、文件覆盖或高危 Shell 命令
- **THEN** 系统为该请求独立发送一张飞书审批卡片

#### Scenario: 只读请求条件合并
- **WHEN** 1000ms 内同一项目路径产生多个只读文件请求且用户启用了只读推送
- **THEN** 系统将这些请求合并为批量审批卡片，且每个文件项都有独立的同意/拒绝按钮和 requestId

#### Scenario: 发送交互卡片
- **WHEN** 系统调用飞书消息发送接口推送审批卡片
- **THEN** 消息类型 MUST 为 `interactive`，消息内容 MUST 作为 JSON 字符串发送

### Requirement: 卡片回调处理
飞书适配器 SHALL 处理 `card.action.trigger` 事件，兼容不同事件包装形态，并将其规范化为通用按钮点击事件；审批核心 SHALL 校验参数和操作人后驱动本地审批任务完成。

#### Scenario: 成功同意审批
- **WHEN** 白名单用户点击飞书卡片的同意按钮且 requestId 对应 pending 任务
- **THEN** 系统调用任务 resolver 放行 Claude 操作，更新任务状态为 allowed，并返回成功 toast

#### Scenario: 成功拒绝审批
- **WHEN** 白名单用户点击飞书卡片的拒绝按钮且 requestId 对应 pending 任务
- **THEN** 系统调用任务 rejecter 或标准拒绝路径拒绝 Claude 操作，更新任务状态为 denied，并返回成功 toast

#### Scenario: 事件载荷兼容解析
- **WHEN** 系统收到卡片按钮事件
- **THEN** 系统 MUST 兼容 `data.event` 或直接 `data`、对象或 JSON 字符串形式的 `action.value`、`requestId` 或 `request_id` 字段，以及多种 operator OpenID 字段路径

#### Scenario: 非白名单用户点击
- **WHEN** 非白名单 OpenID 用户点击审批按钮
- **THEN** 系统拒绝该操作、不改变审批任务状态、返回无权限 toast，并向配置人发送告警

#### Scenario: 请求已处理或过期
- **WHEN** 卡片回调中的 requestId 不存在或任务状态不是 pending
- **THEN** 系统不重复执行审批动作，并返回该请求已处理或已过期的提示

### Requirement: 本地与飞书双向同步
系统 SHALL 在本地弹窗审批与飞书远程审批之间同步状态，并以最先到达的审批结果为准。

#### Scenario: 飞书审批关闭本地弹窗
- **WHEN** 用户通过飞书卡片完成审批
- **THEN** 系统通过 IPC 通知渲染进程关闭对应本地弹窗或显示已处理状态

#### Scenario: 本地审批更新飞书卡片
- **WHEN** 用户通过本地弹窗完成审批且存在飞书消息 ID
- **THEN** 系统更新飞书卡片，将按钮置灰并展示审批结果、审批人和时间

#### Scenario: 双端同时操作冲突
- **WHEN** 本地弹窗和飞书卡片几乎同时提交同一审批任务
- **THEN** 系统只接受第一个到达的结果，后续操作必须提示该请求已被处理

#### Scenario: Broker 不可用降级
- **WHEN** Claude Hook 无法连接 Local Broker 或 Broker 健康检查失败
- **THEN** 系统 MUST 降级为本地弹窗审批，不得因远程审批不可用而中断现有本地权限流程
