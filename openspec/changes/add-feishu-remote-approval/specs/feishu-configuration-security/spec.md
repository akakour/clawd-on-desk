## ADDED Requirements

### Requirement: 飞书配置界面
系统 SHALL 在设置页面新增消息平台配置区域，MVP1 展示「飞书通知」分页，用于配置飞书远程审批、消息推送、Webhook 降级、远程指令和安全白名单；结构上 SHALL 预留后续钉钉、企业微信等平台配置入口。

#### Scenario: 基础开关配置
- **WHEN** 用户打开飞书通知设置页
- **THEN** 系统展示飞书功能总开关、任务通知推送开关、权限审批卡片推送开关、远程指令总开关和高危操作开关

#### Scenario: 长连接配置
- **WHEN** 用户配置飞书自建应用
- **THEN** 系统允许输入 AppID、AppSecret、接收对象、群 ID、审批超时时间，并展示连接状态

#### Scenario: 连通测试
- **WHEN** 用户点击连通测试按钮
- **THEN** 系统尝试建立飞书长连接并发送测试消息，随后展示测试成功或失败原因

### Requirement: AppSecret 安全存储
系统 SHALL 使用 Electron safeStorage 加密保存 AppSecret，配置文件不得明文保存 AppSecret。

#### Scenario: 保存 AppSecret
- **WHEN** 用户保存飞书 AppSecret 且 safeStorage 可用
- **THEN** 系统使用 safeStorage 加密 AppSecret，并仅将加密后的 Base64 字符串写入配置

#### Scenario: 读取 AppSecret
- **WHEN** 飞书服务启动且配置中存在加密 AppSecret
- **THEN** 系统使用 safeStorage 解密后用于创建飞书客户端

#### Scenario: safeStorage 不可用
- **WHEN** safeStorage 在当前系统环境不可用
- **THEN** 系统 MUST 不明文落盘 AppSecret，并提示用户切换为每次启动手动输入模式

### Requirement: OpenID 白名单管理
系统 SHALL 允许用户维护飞书 OpenID 白名单，只有白名单用户可以执行审批和远程指令。

#### Scenario: 手动维护白名单
- **WHEN** 用户在设置页新增、删除、清空或批量导入 OpenID
- **THEN** 系统保存更新后的白名单，并用于后续审批和指令校验

#### Scenario: 自动获取 OpenID
- **WHEN** 用户点击获取我的 OpenID 且飞书 API 可用
- **THEN** 系统获取当前用户 OpenID 并填入或提示加入白名单

#### Scenario: 消息兜底获取 OpenID
- **WHEN** API 无法直接获取用户 OpenID 且用户向机器人发送任意消息
- **THEN** 系统从消息事件中的发送人字段提取 OpenID，并提示用户加入白名单

### Requirement: 审计日志
系统 SHALL 将飞书审批、本地审批同步、远程指令、非法操作和关键失败写入审计日志。

#### Scenario: 记录审批结果
- **WHEN** 任一审批任务被同意、拒绝、超时或因冲突被忽略
- **THEN** 系统向 `~/.clawd/logs/feishu-audit.log` 追加 JSON Lines 审计记录，包含时间、requestId、动作、操作人、结果、详情和来源

#### Scenario: 记录远程指令
- **WHEN** 白名单用户执行远程指令或高危指令确认
- **THEN** 系统写入审计记录，包含指令名、操作人、执行结果和失败原因

#### Scenario: 记录非法操作
- **WHEN** 非白名单用户尝试审批或发送指令
- **THEN** 系统写入失败审计记录，并保留操作者 OpenID 和被拒绝原因

### Requirement: 平台配置指引
系统 SHALL 提供用户侧飞书开放平台配置说明，明确纯 WebSocket 模式所需应用能力、事件和权限。

#### Scenario: 展示配置要求
- **WHEN** 用户查看飞书通知设置或部署文档
- **THEN** 系统说明需要创建飞书自建应用、启用机器人、选择长连接接收事件、订阅 `card.action.trigger` 与 `im.message.receive_v1`，并开通消息、卡片和联系人只读权限

#### Scenario: 个人模式限制提示
- **WHEN** 用户选择私聊自己或个人自建应用模式
- **THEN** 系统提示个人自建应用通常仅支持私聊自己，群审批需要团队或企业自建应用并配置群 ID
