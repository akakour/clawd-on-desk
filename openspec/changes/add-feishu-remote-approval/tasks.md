## 1. 基础设施与依赖

- [x] 1.1 检查现有项目结构，定位配置读写、Electron 主进程、渲染进程设置页、Claude 权限 Hook、本地弹窗和日志模块入口
- [x] 1.2 在项目依赖中加入 `@larksuiteoapi/node-sdk` 和 `uuid`，并确认打包环境可在 Electron 主进程/worker 中加载
- [x] 1.3 新建 `src/services/messaging/` 通用消息对接层目录，建立平台无关模型、适配器接口、适配器注册、发送队列和事件分发模块边界
- [x] 1.4 新建 `src/services/messaging/adapters/feishu/` 飞书适配器目录，承载飞书连接、卡片渲染、事件解析和平台私有 API 调用
- [x] 1.5 新增飞书配置默认值，确保 `feishu.enabled=false` 时现有本地审批行为不变

## 1A. 本地 Broker 部署组件

- [x] 1A.1 新增 Local Broker 进程/sidecar 入口，承载通用消息对接层、审批任务池、发送队列、平台适配器和审计日志
- [x] 1A.2 实现 Broker 单例机制，通过端口锁、文件锁或系统互斥锁保证同一用户上下文下只有一个有效 Broker
- [x] 1A.3 实现 Broker 健康检查与运行时元信息，记录 endpoint、PID、版本、启动时间和连接状态
- [x] 1A.4 实现首次 `clawd-on-desk` 启动自动拉起 Broker；若 Broker 已存在则连接复用，不重复创建飞书长连接
- [x] 1A.5 实现 Broker 本机 API/IPC，供 Claude Hook、桌面主进程和后续 agent 会话提交审批、订阅状态、发送通知和执行测试
- [x] 1A.6 为 Broker API 增加本机访问控制，仅允许环回地址/本机 IPC，并使用访问令牌、文件权限或等价机制限制调用方
- [x] 1A.7 实现 Broker 崩溃、陈旧锁、端口占用和版本不匹配时的降级策略，确保 Hook 可回退本地审批
- [x] 1A.8 调整飞书适配器生命周期，使同机多 Claude/agent 会话共享 Broker 内唯一飞书 WebSocket 连接
- [x] 1A.9 补充 Broker 单例、多会话共享、自动拉起、崩溃降级和唯一飞书长连接的自动化测试或手动验收脚本

## 2. 事件总线与审批抽象

- [x] 2.1 新增或扩展全局事件总线，标准化发布 AI 任务状态、权限申请、审批结果和远程指令事件
- [x] 2.2 将现有 Claude 权限 Hook 的本地弹窗等待逻辑抽象为 `waitForApproval` 或等价接口
- [x] 2.3 在审批请求中统一生成 `requestId`，携带 PID、项目路径、操作类型、文件路径或命令摘要、风险等级和超时时间
- [x] 2.4 保持本地弹窗审批作为默认来源，验证飞书功能关闭时权限审批流程不回退

## 3. 通用消息对接层与飞书连接服务

- [x] 3.1 定义通用消息模型：文本消息、状态通知、审批卡片、确认卡片、消息更新请求和发送结果
- [x] 3.2 定义通用事件模型：按钮点击、文本消息、连接状态变化、发送失败，并包含 platform、operatorId、rawEvent 等字段
- [x] 3.3 定义平台适配器接口和 capabilities，区分互动卡片、卡片回调、卡片更新、文本指令、Webhook 单向通知等能力
- [x] 3.4 实现适配器注册和平台能力探测，确保单向 Webhook 不会被注册为远程审批来源
- [x] 3.5 实现飞书适配器 worker 入口，使用 `worker_threads` 承载飞书 WebSocket 长连接
- [x] 3.6 使用 `@larksuiteoapi/node-sdk` 创建 REST Client、WSClient 和 EventDispatcher
- [x] 3.7 注册 `card.action.trigger` 和 `im.message.receive_v1` 事件处理器，将飞书私有事件规范化为通用事件后转发给主进程服务
- [x] 3.8 实现连接状态管理：未连接、连接中、已在线、断开、错误
- [x] 3.9 实现断线重连和指数退避策略，最大退避 60 秒
- [x] 3.10 实现关闭流程，应用退出或功能关闭时正常停止长连接并清理 worker

## 4. 审批任务池

- [x] 4.1 实现 `feishu-task-manager`，支持新增、查询、完成、超时、清理审批任务
- [x] 4.2 保存 resolver/rejecter、timeoutTimer、operationType、filePath、command、projectPath、status、feishuMessageId、localDialogId 等字段
- [x] 4.3 实现默认 300 秒、可配置 60-600 秒的审批超时，超时后自动拒绝并清理任务
- [x] 4.4 实现最大 50 条待审批任务容量限制，超限按 FIFO 拒绝并记录通知或日志
- [x] 4.5 实现原子化先到先得状态迁移，防止本地和飞书重复审批

## 5. 飞书卡片与消息发送

- [x] 5.1 实现通用消息层的统一发送消息方法，并由飞书适配器封装 `client.im.message.create`，确保飞书平台的 `content` 始终为 JSON 字符串
- [x] 5.2 实现权限审批互动卡片模板，包含标题、项目路径、操作详情、风险等级、超时信息、同意/拒绝按钮
- [x] 5.3 实现按钮 `value` 写入 `requestId` 和 `action`，支持单请求卡片和批量只读文件卡片
- [x] 5.4 实现写入/覆盖文件和高危 Shell 命令独立推送卡片
- [x] 5.5 实现 1000ms 内同项目只读请求的条件合并推送，且每个文件项保持独立按钮
- [x] 5.6 实现卡片状态更新：按钮置灰、展示审批人、审批结果和操作时间
- [x] 5.7 实现卡片发送失败重试和失败降级，不阻塞本地审批主流程

## 6. 卡片回调与双向同步

- [x] 6.1 实现卡片事件兼容解析函数，支持 `data.event`/`data`、对象/JSON 字符串 `action.value`、`requestId`/`request_id`
- [x] 6.2 实现 operator OpenID 多路径提取：`operator.open_id`、`operator.operator_id.open_id`、`operator.user_id`、`operator.operator_id.user_id`
- [x] 6.3 在回调处理中校验 action 只能为 `allow` 或 `deny`，参数缺失时返回错误 toast 并记录摘要日志
- [x] 6.4 对白名单用户的有效 allow/deny 回调调用任务池完成逻辑，解除 Claude 阻塞
- [x] 6.5 对非白名单用户返回无权限 toast，不改变任务状态，并向配置人发送告警
- [x] 6.6 对不存在、超时或已处理 requestId 返回已处理/已过期提示
- [x] 6.7 实现飞书审批完成后通过 IPC 关闭或更新本地弹窗
- [x] 6.8 实现本地弹窗审批完成后更新飞书卡片状态

## 7. 消息推送与 Webhook 降级

- [x] 7.1 实现 AI 任务状态通知事件映射：`agent_start`、`agent_running`、`agent_finish`、`agent_error`、`permission_request`、`idle_sleep`、`agent_stop`
- [x] 7.2 实现成功、告警、权限申请等飞书消息模板
- [x] 7.3 实现异步发送队列，失败最多重试 3 次，整体限流 1 分钟 10 条
- [x] 7.4 实现通知开关和推送事件过滤配置
- [x] 7.5 实现普通群 Webhook 单向通知发送和测试推送
- [x] 7.6 确保仅 Webhook 可用时不承诺或执行远程审批能力

## 8. 文本远程指令

- [x] 8.1 实现 `feishu-command` 文本消息解析，兼容 JSON 字符串和对象形式的 message content
- [x] 8.2 从 `data.event.message.sender.sender_id.open_id` 提取发送人 OpenID 并执行白名单校验
- [x] 8.3 实现 `status` 指令，返回 AI 状态、待审批数量和运行时长
- [x] 8.4 实现 `log` 指令，返回最近 10 行 AI 执行日志摘要
- [x] 8.5 实现 `show`、`hide`、`sleep`、`wake`、`restart` 客户端控制指令
- [x] 8.6 实现 `stop`、`approveall`、`denyall` 高危指令入口，并受高危指令开关控制
- [x] 8.7 实现高危指令确认卡片，3 分钟内确认后执行，超时自动取消
- [x] 8.8 将所有指令执行结果回推飞书并写入审计日志

## 9. 配置、安全与审计

- [x] 9.1 扩展本地配置结构，新增 `feishu` 节点及默认值
- [x] 9.2 实现 AppSecret 保存时 safeStorage 加密和 Base64 存储
- [x] 9.3 实现 AppSecret 读取时 safeStorage 解密，safeStorage 不可用时切换为启动时手动输入模式
- [x] 9.4 实现 OpenID 白名单增删改、批量导入、清空和持久化
- [x] 9.5 实现获取 OpenID 功能，优先调用 API，失败时支持用户向机器人发消息后从事件中提取
- [x] 9.6 实现 `~/.clawd/logs/feishu-audit.log` JSON Lines 审计日志追加
- [x] 9.7 审计记录覆盖审批通过、拒绝、超时、冲突、远程指令、非法用户和关键失败

## 10. 设置页面与 IPC

- [x] 10.1 在设置页面新增消息平台配置区域，MVP1 提供「飞书通知」分页，并预留后续钉钉、企业微信分页或入口
- [x] 10.2 实现飞书功能总开关、通知开关、审批开关、远程指令开关和高危指令开关
- [x] 10.3 实现 AppID、AppSecret、接收类型、群 ID、Webhook、Webhook 关键词、审批超时时间配置表单
- [x] 10.4 实现连接状态实时展示：在线、断开、连接中、错误
- [x] 10.5 实现连通测试、测试消息、测试 Webhook、获取我的 OpenID 按钮
- [x] 10.6 实现白名单列表编辑、批量导入和清空确认交互
- [x] 10.7 增加 IPC 通道，用于配置保存、连接状态推送、弹窗关闭、卡片状态同步和测试结果返回

## 11. 文档与飞书平台指引

- [x] 11.1 编写用户部署文档，说明飞书开放平台创建自建应用、启用机器人、选择长连接接收事件
- [x] 11.2 文档中明确需要订阅 `card.action.trigger` 和 `im.message.receive_v1`，并配置卡片回传交互能力
- [x] 11.3 文档中列出所需 API 权限：消息发送、卡片读写、联系人只读等
- [x] 11.4 文档中说明个人自建应用私聊限制和团队群审批配置方式
- [x] 11.5 文档中说明 AppSecret 安全存储、OpenID 白名单、Webhook 仅单向通知和无内网穿透安全边界

## 12. 测试与验收

- [x] 12.1 基于 `minimal-test.js` 形成飞书最小闭环回归测试或手动测试脚本
- [x] 12.2 验证 Shell/文件写入权限申请可推送飞书卡片并通过手机同意/拒绝解除 Claude 阻塞
- [x] 12.3 验证本地弹窗审批与飞书审批双向同步和冲突处理
- [x] 12.4 验证审批超时自动拒绝、卡片状态更新和任务池清理
- [x] 12.5 验证非白名单用户审批和指令均被拒绝并产生告警/审计记录
- [x] 12.6 验证网络断开、AppSecret 错误、飞书 API 失败时降级为本地审批且程序不崩溃
- [x] 12.7 验证 AI 状态通知、Webhook 单向通知和通知限流/重试
- [x] 12.8 验证文本指令和高危指令二次确认流程
- [x] 12.9 验证配置文件不包含明文 AppSecret，safeStorage 不可用时不会明文落盘
- [x] 12.10 验证审批核心、通知模块和远程指令模块只依赖通用消息对接层，不直接依赖飞书 SDK
- [x] 12.11 运行项目现有自动化测试、构建或打包检查，确认默认关闭飞书功能时无回归
