## Context

Clawd 现有权限审批主要依赖本地桌面弹窗。该模式在用户离开电脑后无法及时响应 Claude 权限申请，尤其是文件写入、覆盖和 Shell 命令等高风险操作，会导致 AI 任务阻塞或等待超时拒绝。

本变更引入平台无关的通用消息对接层，审批核心、通知队列、文本指令和配置界面优先依赖统一接口，而不是直接依赖某一个机器人平台 SDK。MVP1 基于已验证的 `minimal-test.js` 最小闭环实现飞书适配器：使用 `@larksuiteoapi/node-sdk` 创建飞书 REST Client、WSClient 和 EventDispatcher，通过 `client.im.message.create` 发送 `interactive` 卡片，通过 WebSocket 接收 `card.action.trigger` 与 `im.message.receive_v1` 事件。该闭环证明了不需要本机公网端口、HTTP 回调服务或内网穿透即可完成飞书卡片审批回传。

主要约束：

- 运行载体是 Electron + Node.js，长连接不得阻塞 UI 主进程。
- 本机只能主动出站连接飞书，不新增公网入站监听。
- 同一台设备上允许同时存在多个 Claude/agent 会话，但同一套飞书 AppID/AppSecret 只能由一个本地 Broker 持有 WebSocket 长连接。
- AppSecret 不得明文写入配置文件。
- 远程审批必须与本地弹窗并行存在，不能破坏本地兜底流程。
- 所有产出文档使用中文。

## Goals / Non-Goals

**Goals:**

- 建立通用消息对接层，抽象平台适配器、统一消息模型、统一回调模型、能力探测、发送队列和降级策略。
- 引入本地 Broker 服务作为独立部署组件，统一承载同机多 Claude/agent 会话的审批、通知、指令和消息平台连接。
- MVP1 由本地 Broker 建立唯一飞书自建应用 WebSocket 长连接，接收卡片按钮和文本消息事件。
- 将 Claude 权限申请抽象为可由多来源唤醒的审批任务，支持本地弹窗和具备审批能力的消息平台任一端先到先得；MVP1 启用飞书。
- 提供互动卡片推送、卡片状态更新、超时自动拒绝、冲突提示和审计日志。
- 提供 AI 状态消息推送、普通群 Webhook 单向通知降级和文本远程指令控制。
- 提供配置界面、安全存储、OpenID 白名单、连通测试和平台配置指引。
- 网络异常、SDK 异常、配置错误时自动降级为本地审批，不影响 Claude 本地流程。

**Non-Goals:**

- MVP1 不实现钉钉、企业微信、Slack 等其他平台的具体适配器，但通用消息对接层必须为后续新增适配器预留扩展点。
- 不实现 frp/ngrok、HTTP 回调服务、本机公网端口监听或中继服务器。
- 不把普通群 Webhook 扩展为双向审批；Webhook 只用于单向通知。
- 不持久化 resolver/rejecter 函数；审批任务池仅在当前进程内存中有效。
- 不绕过 Claude 或系统自身的权限模型，只负责把用户明确审批结果传回现有 Hook 流程。

## Decisions

### 1. 先抽象通用消息对接层，再实现飞书适配器

新增平台无关的消息对接层，建议目录为 `src/services/messaging/`。审批、通知、指令和配置模块依赖该层暴露的统一接口；飞书作为 MVP1 的首个适配器实现，建议放在 `src/services/messaging/adapters/feishu/`。

通用层职责：

- 定义统一消息模型：文本消息、Markdown/富文本消息、互动卡片、审批卡片、确认卡片、状态更新卡片。
- 定义统一事件模型：按钮点击事件、文本消息事件、连接状态事件、发送失败事件。
- 定义适配器能力模型：`supportsInteractiveCard`、`supportsCardUpdate`、`supportsTextCommand`、`supportsWebhookNotify`、`requiresOutboundOnlyConnection` 等。
- 管理适配器注册、生命周期、连接状态聚合、发送队列、限流重试和回调分发。
- 将平台私有字段转换为平台无关载荷，例如把飞书 OpenID 映射为统一的 `operatorId`。

适配器接口建议包含：

```ts
interface MessagePlatformAdapter {
  platform: 'feishu' | 'dingtalk' | 'wechat-work' | string
  capabilities: PlatformCapabilities
  start(config): Promise<void>
  stop(): Promise<void>
  sendMessage(message): Promise<SendResult>
  sendApprovalCard(card): Promise<SendResult>
  updateMessage(update): Promise<UpdateResult>
  onEvent(handler): void
  testConnection(): Promise<TestResult>
}
```

理由：

- 飞书是 MVP1 的落地平台，但审批核心不应绑定飞书 SDK，否则后续接入钉钉机器人、企业微信会重复改造审批流程。
- 通用层可统一发送队列、审计、白名单、错误处理和降级能力，减少平台适配器重复代码。
- 平台能力差异可以通过 capabilities 显式表达，避免 Webhook 这类单向通道被误用于审批。

替代方案：直接实现 `src/services/feishu/` 并让业务模块调用飞书 SDK。该方案 MVP 快，但会把 requestId、卡片、回调、指令解析和发送重试全部耦合到飞书，后续扩展成本高，因此不采用。

### 2. 本地 Broker 作为独立部署组件承载消息控制面

新增 Local Broker（本地 Broker）作为独立于桌面 UI 的本机服务/sidecar 组件。它可由首次启动的 `clawd-on-desk` 自动拉起；若 Broker 已存在，后续桌面实例、Claude Hook 或 agent 会话只连接已有 Broker，不再各自创建飞书长连接。

Broker 职责：

- 作为同一设备上的唯一消息控制面，持有通用消息对接层、平台适配器注册表、发送队列、连接状态和审批任务池。
- 作为同一设备上的唯一飞书 WebSocket owner，避免多个 Claude/Clawd 实例使用同一 AppID/AppSecret 建立多条长连接后抢占或错收卡片事件。
- 对本机 Claude Hook、桌面主进程和后续 agent 运行时暴露本地 IPC/API，建议优先使用 localhost 仅环回地址、Unix Domain Socket 或 Named Pipe；接口只允许本机访问，不对公网开放。
- 统一处理 `requestId` 生成、审批任务登记、远程卡片发送、按钮回调匹配、文本指令执行、审计日志和连接状态广播。
- 为未来钉钉、企业微信等平台适配器提供同样的单例连接与事件分发边界。

部署关系：

```plain
┌────────────────────────── 本机设备 ──────────────────────────┐
│                                                              │
│  Claude 会话 A ─┐                                           │
│  Claude 会话 B ─┼─> Clawd Hook / Local API ─┐                │
│  Agent 会话 N ──┘                           │                │
│                                          ┌──▼─────────────┐  │
│  Clawd Desktop UI ─ settings/status ───> │ Local Broker   │  │
│                                          │ - 审批任务池    │  │
│                                          │ - 消息对接层    │  │
│                                          │ - 飞书适配器    │  │
│                                          │ - 审计日志      │  │
│                                          └──┬─────────────┘  │
│                                             │唯一 WS 出站连接 │
└─────────────────────────────────────────────┼────────────────┘
                                              ▼
                                          飞书平台
```

启动与单例策略：

1. `clawd-on-desk` 首次启动时先探测 Broker 健康状态。
2. 若 Broker 不存在，桌面主进程以子进程/sidecar 方式拉起 Broker，并等待健康检查通过。
3. 若 Broker 已存在，当前桌面进程只连接 Broker 并订阅状态，不再初始化飞书 WSClient。
4. Broker 启动时通过端口锁、文件锁或操作系统互斥锁保证单例；并将连接端点、PID、版本和启动时间写入本机运行时目录。
5. Broker 退出或崩溃时，桌面进程可按退避策略重启；Claude Hook 在 Broker 不可用时降级为本地审批。

理由：

- 正式环境会存在多个 Claude/agent 会话；如果每个会话或每个 Clawd 实例都创建飞书 WSClient，同一 AppID/AppSecret 下的卡片回调可能被错误实例消费，导致真正持有 resolver 的进程收不到审批结果。
- Broker 将“连接飞书”和“解除本地阻塞”集中到同一个本机控制面，确保同机多会话共享同一任务池和同一事件入口。
- 桌面 UI 可以退出或重启而不必立即中断 Broker；远程审批能力与 UI 生命周期解耦，更接近后台服务语义。
- 该设计仍满足无公网入站、无内网穿透要求，因为 Broker 只监听本机环回/本机 IPC，飞书方向仍是主动出站长连接。

替代方案：每个 Claude 会话内嵌一个飞书适配器。该方案在单会话测试中可用，但无法保证生产多会话场景下的事件归属，因此不采用。

### 3. 飞书长连接使用 worker_threads 承载

飞书 WebSocket 客户端运行在 Broker 管理的独立 worker 中，Broker 主循环只负责生命周期管理、配置下发、IPC 转发和状态展示。

理由：

- 避免长连接、重连、事件处理或 SDK 内部逻辑阻塞 Electron 主进程。
- 便于隔离网络异常，worker 崩溃后可由主进程重启。
- 与 PRD 中性能要求一致。

替代方案：直接在主进程运行 WSClient。该方案实现简单，但异常隔离差，网络回调与 UI/窗口管理耦合度高，因此不采用。

### 4. 使用已验证的 `@larksuiteoapi/node-sdk` 实现飞书适配器

REST 客户端使用：

```js
new lark.Client({ appId, appSecret, appType: lark.AppType.SelfBuild, domain: lark.Domain.Feishu })
```

WebSocket 客户端使用：

```js
new lark.WSClient({ appId, appSecret })
```

事件使用：

```js
const eventDispatcher = new lark.EventDispatcher({})
eventDispatcher.register({ 'card.action.trigger': handler })
eventDispatcher.register({ 'im.message.receive_v1': handler })
wsClient.start({ eventDispatcher })
```

理由：

- `minimal-test.js` 已验证该包名、调用方式、交互卡片和事件回调可跑通。
- 飞书发送消息接口要求 `content` 为 JSON 字符串，设计中统一封装，避免业务层重复处理。

替代方案：使用未验证的 `@lark-project/node-sdk` 或手写 HTTP/WebSocket 调用。前者包名与验证代码不一致，后者增加鉴权、token 刷新和事件处理复杂度，因此不采用。

### 5. 权限审批统一进入 Broker 审批任务池

Claude Hook 捕获权限请求后向本地 Broker 提交审批申请；Broker 生成或接收 `requestId`，创建审批任务并保存 resolver/rejecter 或等价的挂起响应句柄、超时定时器、操作详情、本地弹窗 ID、飞书消息 ID 和状态。所有审批来源都通过 Broker 任务池完成状态迁移。

状态流转：

- `pending` → `allowed`
- `pending` → `denied`
- `pending` → `timeout`

理由：

- resolver/rejecter 或挂起响应句柄只能存在于当前本机 Broker 生命周期内，Broker 任务池是解除阻塞的唯一可信位置。
- 双渠道、多会话审批需要原子化先到先得处理，任务池可集中做冲突判断。
- 容量限制、超时清理和审计日志都可在任务池边界统一实现。

替代方案：本地弹窗、各 Claude 会话和飞书各自维护审批状态。该方案容易出现双端状态不一致、重复放行、重复拒绝和事件被非 owner 实例消费，因此不采用。

### 6. 平台事件载荷必须先规范化再进入审批核心

适配器负责把平台私有事件转换为统一的 `MessagePlatformEvent`。飞书适配器的卡片按钮事件解析不假设固定结构，按以下优先级读取：

- 事件主体：`data.event`，否则 `data`
- 按钮值：`event.action.value`，否则 `data.action.value`
- `value` 支持对象或 JSON 字符串
- 请求 ID 支持 `requestId` 与 `request_id`
- 操作人 OpenID 依次读取 `operator.open_id`、`operator.operator_id.open_id`、`operator.user_id`、`operator.operator_id.user_id`

理由：

- `minimal-test.js` 说明 EventDispatcher 在 WebSocket/HTTP 场景下可能传入解包后事件，也可能保留 event 包装。
- 兼容解析可减少 SDK 版本差异和平台事件形态差异造成的误拒绝。

替代方案：只按一种事件结构解析。该方案实现简单但健壮性不足，因此不采用。

### 7. 本地弹窗与远程消息卡片双向同步

本地弹窗审批成功后，通过通用消息层调用对应平台适配器的消息更新能力，置灰按钮并展示审批人、结果和时间。远程审批成功后，通过 IPC 通知渲染进程关闭本地弹窗。若另一端随后操作，返回已处理/已过期提示。MVP1 由飞书适配器实现卡片更新；后续平台如果不支持卡片更新，应通过 capabilities 降级为发送结果通知。

理由：

- 用户在任一端完成审批后都应看到一致状态。
- 防止重复审批或误以为操作未生效。

替代方案：只解除 Claude 阻塞，不同步 UI。该方案体验差且容易引起误操作，因此不采用。

### 8. 安全边界以平台用户 ID 白名单、Broker 本机访问控制和 safeStorage 为核心

- AppSecret 使用 Electron `safeStorage` 加密后再 Base64 写入配置。
- `safeStorage` 不可用时不落盘明文，改为启动时手动输入。
- Broker 的本地 API 只绑定环回地址或本机 IPC，并使用启动时生成的本机访问令牌、文件权限或等价机制限制调用方。
- 所有卡片审批和文本指令都必须通过平台用户 ID 白名单校验；MVP1 的飞书平台用户 ID 为 OpenID。
- 非白名单操作返回 toast，并向配置人推送告警。
- 所有审批和指令结果写入 JSON Lines 审计日志。

理由：

- 飞书平台鉴权只能证明事件来自飞书，不能证明操作者被本地授权。
- AppSecret 是长期凭据，必须避免明文落盘。

替代方案：只依赖飞书应用权限。该方案无法阻止同群非授权用户点击卡片或发送指令，因此不采用。

### 9. 消息推送走通用异步队列，Webhook 只作为通知降级

AI 状态、审批通知和错误通知进入通用消息发送队列，失败最多重试 3 次，整体限流 1 分钟 10 条。具备互动卡片和回调能力的平台适配器可承载审批；普通群 Webhook 这类单向通道只发送通知，不承载审批回调。

理由：

- 推送失败不能阻塞 Claude Hook 或 UI。
- Webhook 无法回传按钮审批，不应伪装成双向能力。

替代方案：业务流程中同步调用飞书 API。该方案在网络波动时会拖慢主流程，因此不采用。

### 10. 远程高危指令必须二次确认

`stop`、`approveall`、`denyall` 等高危指令先回复确认卡片，用户 3 分钟内点击确认后才执行。高危指令还受总开关控制。

理由：

- 批量审批和终止任务具有不可逆风险。
- 文本消息容易误触或被复制粘贴误发。

替代方案：收到文本立即执行。该方案风险过高，因此不采用。

## Risks / Trade-offs

- [飞书 SDK 事件结构随版本变化] → 保留兼容解析、原始事件摘要日志和最小闭环回归测试。
- [网络断开导致远程审批不可用] → 连接状态标红，自动指数退避重连，权限请求降级为本地弹窗审批。
- [飞书 API 限流或发送失败] → 发送队列限流、最多 3 次重试，失败后保留本地审批，不阻塞 Claude。
- [safeStorage 在部分 Linux 环境不可用] → 不明文存储 AppSecret，提示用户切换为启动时手动输入。
- [Broker 单例锁残留或端口被占用] → 启动时校验 PID/健康检查，发现陈旧锁后清理；端口冲突时提示并降级本地审批。
- [Broker 崩溃导致挂起审批丢失] → Claude Hook 等待 Broker 响应时设置超时；桌面进程按退避重启 Broker，未完成任务记录审计并回退本地审批。
- [任务池 resolver 只能存在于内存] → Broker 退出时关闭长连接并拒绝未处理任务，审计日志记录退出清理。
- [多人群聊误操作] → OpenID 白名单二次校验、非白名单 toast 拒绝、配置人告警和审计记录。
- [批量读文件合并导致卡片复杂] → 仅对 1000ms 内同项目只读请求合并，写入和高危 Shell 始终独立卡片。
- [个人自建应用群聊能力受限] → 设置页和部署文档明确个人模式仅私聊，多人群审批需要团队/企业自建应用。

## Migration Plan

1. 新增依赖和飞书服务目录，不改变默认行为；默认 `feishu.enabled=false`。
2. 引入 Broker 进程入口、单例锁、健康检查和本机 API；首次 `clawd-on-desk` 启动时自动拉起 Broker。
3. 引入全局事件总线，将现有 AI 状态和权限请求标准化发布，同时保持旧消费方可继续工作。
4. 抽象 `waitForApproval`，先接入本地弹窗来源，确保旧流程不回退。
5. 将通用消息对接层、飞书适配器和审批任务池迁移到 Broker 边界，由桌面主进程和 Hook 通过本机 API 调用。
6. 接入飞书卡片推送和 WebSocket 回调，在功能开关关闭或 Broker 不可用时完全不影响现有本地流程。
7. 接入设置页、安全存储、白名单、连通测试和状态展示。
8. 接入消息推送、Webhook 降级、文本指令和高危二次确认。
9. 补充用户部署文档和测试用例。

回滚策略：关闭 `feishu.enabled` 即回到纯本地审批；如依赖或 worker 异常，主流程自动降级为本地弹窗。实现层面应保持飞书模块边界独立，便于回滚相关代码。