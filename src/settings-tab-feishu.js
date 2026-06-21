"use strict";

(function initSettingsTabFeishu(root) {
  let coreRef = null;
  let latestStatus = null;
  let subscribedStatus = false;

  function currentConfig() {
    const snapshot = coreRef && coreRef.state && coreRef.state.snapshot;
    const cfg = snapshot && snapshot.feishu;
    return {
      enabled: !!(cfg && cfg.enabled),
      notificationsEnabled: !!(cfg && cfg.notificationsEnabled),
      approvalEnabled: !!(cfg && cfg.approvalEnabled),
      remoteCommandEnabled: !!(cfg && cfg.remoteCommandEnabled),
      highRiskCommandEnabled: !!(cfg && cfg.highRiskCommandEnabled),
      brokerHeartbeatEnabled: !!(cfg && cfg.brokerHeartbeatEnabled),
      appId: cfg && typeof cfg.appId === "string" ? cfg.appId : "",
      appSecret: cfg && typeof cfg.appSecret === "string" ? cfg.appSecret : "",
      appSecretEncrypted: cfg && typeof cfg.appSecretEncrypted === "string" ? cfg.appSecretEncrypted : "",
      receiveType: cfg && cfg.receiveType === "group" ? "group" : "private",
      openId: cfg && typeof cfg.openId === "string" ? cfg.openId : "",
      groupId: cfg && typeof cfg.groupId === "string" ? cfg.groupId : "",
      webhook: cfg && typeof cfg.webhook === "string" ? cfg.webhook : "",
      webhookKeyword: cfg && typeof cfg.webhookKeyword === "string" ? cfg.webhookKeyword : "",
      timeoutSeconds: cfg && Number.isFinite(cfg.timeoutSeconds) ? cfg.timeoutSeconds : 300,
      whiteList: Array.isArray(cfg && cfg.whiteList) ? cfg.whiteList : [],
      pushEvents: Array.isArray(cfg && cfg.pushEvents) ? cfg.pushEvents : [],
      pushReadOnly: !!(cfg && cfg.pushReadOnly),
      highRiskForcePush: cfg ? cfg.highRiskForcePush !== false : true,
    };
  }

  function saveConfig(next) {
    const cfg = { ...currentConfig(), ...next };
    return window.settingsAPI.update("feishu", cfg).then((result) => {
      if (result && result.status === "ok") coreRef.ops.showToast("飞书设置已保存");
      else coreRef.ops.showToast((result && result.message) || "保存失败", { error: true });
      return result;
    });
  }

  function render(parent, core) {
    coreRef = core;
    if (!subscribedStatus && window.settingsAPI && typeof window.settingsAPI.onFeishuStatusChanged === "function") {
      subscribedStatus = true;
      window.settingsAPI.onFeishuStatusChanged((status) => {
        latestStatus = status;
        if (coreRef && coreRef.state.activeTab === "feishu") coreRef.ops.requestRender({ content: true });
      });
    }
    const cfg = currentConfig();

    const h1 = document.createElement("h1");
    h1.textContent = "消息平台";
    parent.appendChild(h1);

    const subtitle = document.createElement("p");
    subtitle.className = "subtitle";
    subtitle.textContent = "把 Clawd 的权限申请、运行状态和远程指令接到机器人通道。MVP1 使用飞书，后续可接入钉钉和企业微信。";
    parent.appendChild(subtitle);

    const shell = document.createElement("section");
    shell.className = "feishu-console";
    shell.appendChild(renderStatusRail(cfg));
    shell.appendChild(renderRuntimeStatusPanel(cfg));
    shell.appendChild(renderConnectionPanel(cfg));
    shell.appendChild(renderSecurityPanel(cfg));
    shell.appendChild(renderWebhookPanel(cfg));
    parent.appendChild(shell);
  }

  function renderStatusRail(cfg) {
    const rail = document.createElement("div");
    rail.className = "feishu-status-rail";
    rail.innerHTML = `
      <div class="feishu-signal ${cfg.enabled ? "online" : "offline"}"></div>
      <div>
        <div class="feishu-kicker">MVP1 / FEISHU</div>
        <div class="feishu-title">${statusTitle(cfg)}</div>
        <div class="feishu-copy">仅出站 WebSocket，不需要公网端口或内网穿透。</div>
      </div>`;
    return rail;
  }

  function statusTitle(cfg) {
    if (latestStatus && latestStatus.status) return `远程通道：${latestStatus.status}`;
    if (latestStatus && latestStatus.connectionState) return `远程通道：${latestStatus.connectionState}`;
    return cfg.enabled ? "远程通道待连接" : "远程通道关闭";
  }

  function renderRuntimeStatusPanel(cfg) {
    const status = latestStatus || {};
    const card = panel("运行状态", "显示本地 broker、飞书 adapter、心跳和待审批状态。", "status");
    const rows = document.createElement("div");
    rows.className = "feishu-status-grid";
    const connectionState = status.connectionState || (cfg.enabled ? "unknown" : "disabled");
    addStatusItem(rows, "broker", status.started ? "运行中" : (connectionState === "stopped" ? "已停止" : "未启动"));
    addStatusItem(rows, "飞书 adapter", connectionState);
    addStatusItem(rows, "审批", boolStatus(status.approvalEnabled, cfg.approvalEnabled));
    addStatusItem(rows, "通知", boolStatus(status.notificationsEnabled, cfg.notificationsEnabled));
    addStatusItem(rows, "远程指令", boolStatus(status.remoteCommandEnabled, cfg.remoteCommandEnabled));
    addStatusItem(rows, "心跳", status.heartbeatActive ? "运行中" : (boolStatus(status.brokerHeartbeatEnabled, cfg.brokerHeartbeatEnabled)));
    addStatusItem(rows, "待审批", String(Number.isFinite(status.pendingApprovals) ? status.pendingApprovals : 0));
    addStatusItem(rows, "启动时间", status.startedAt || "-");
    addStatusItem(rows, "最后错误", status.lastError || "无");
    card.appendChild(rows);
    addButtonRow(card, [["刷新状态", refreshFeishuStatus]]);
    return card;
  }

  function addStatusItem(parent, label, value) {
    const item = document.createElement("div");
    item.className = "feishu-status-item";
    item.innerHTML = `<span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>`;
    parent.appendChild(item);
  }

  function boolStatus(value, fallback) {
    const enabled = typeof value === "boolean" ? value : fallback === true;
    return enabled ? "开启" : "关闭";
  }

  function refreshFeishuStatus() {
    return window.settingsAPI.command("feishu.status", {}).then((result) => {
      if (result && result.status === "ok") {
        latestStatus = result.feishu || (result.broker && result.broker.status) || latestStatus;
        if (coreRef) coreRef.ops.requestRender({ content: true });
        coreRef.ops.showToast("飞书状态已刷新");
      } else {
        coreRef.ops.showToast((result && result.message) || "状态刷新失败", { error: true });
      }
    });
  }

  function renderConnectionPanel(cfg) {
    const card = panel("飞书自建应用", "配置 AppID/AppSecret 和审批接收对象。Secret 会明文保存到本机偏好文件。", "wire");
    addToggle(card, "启用飞书功能", cfg.enabled, (enabled) => saveConfig({ enabled }));
    addToggle(card, "任务通知", cfg.notificationsEnabled, (notificationsEnabled) => saveConfig({ notificationsEnabled }));
    addToggle(card, "权限审批卡片", cfg.approvalEnabled, (approvalEnabled) => saveConfig({ approvalEnabled }));
    addToggle(card, "远程指令", cfg.remoteCommandEnabled, (remoteCommandEnabled) => saveConfig({ remoteCommandEnabled }));
    addToggle(card, "高危指令", cfg.highRiskCommandEnabled, (highRiskCommandEnabled) => saveConfig({ highRiskCommandEnabled }));
    addToggle(card, "broker 心跳（10分钟）", cfg.brokerHeartbeatEnabled, (brokerHeartbeatEnabled) => saveConfig({ brokerHeartbeatEnabled }));
    addInput(card, "App ID", cfg.appId, (appId) => saveConfig({ appId }));
    addInput(card, "App Secret", cfg.appSecret, (appSecret) => saveConfig({ appSecret }), {
      placeholder: cfg.appSecret || cfg.appSecretEncrypted ? "已保存，输入新值可替换" : "输入 App Secret",
      password: true,
    });
    addSelect(card, "接收对象", cfg.receiveType, [{ value: "private", label: "私聊自己" }, { value: "group", label: "指定群聊" }], (receiveType) => saveConfig({ receiveType }));
    addInput(card, "我的 OpenID", cfg.openId, (openId) => saveConfig({
      openId,
      whiteList: openId && !cfg.whiteList.includes(openId) ? [openId, ...cfg.whiteList] : cfg.whiteList,
    }));
    addInput(card, "群 ID", cfg.groupId, (groupId) => saveConfig({ groupId }));
    addInput(card, "审批超时（秒）", String(cfg.timeoutSeconds), (value) => saveConfig({ timeoutSeconds: Number(value) || 300 }), { type: "number" });
    addButtonRow(card, [
      ["测试连接", () => runCommandToast("feishu.testConnection", {}, "测试请求已发送")],
      ["获取我的 OpenID", () => runCommandToast("feishu.getMyOpenId", {}, "已尝试获取 OpenID")],
      ["清空飞书配置", clearFeishuConfig],
    ]);
    return card;
  }

  function clearFeishuConfig() {
    return saveConfig({
      appId: "",
      appSecret: "",
      appSecretEncrypted: "",
      openId: "",
      groupId: "",
      whiteList: [],
    });
  }

  function renderSecurityPanel(cfg) {
    const card = panel("审批白名单", "只有名单内 OpenID 可以审批卡片或发送远程指令。", "guard");
    addTextArea(card, "OpenID 列表（每行一个）", cfg.whiteList.join("\n"), (value) => {
      const whiteList = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      return saveConfig({ whiteList });
    });
    addToggle(card, "只读文件也推送", cfg.pushReadOnly, (pushReadOnly) => saveConfig({ pushReadOnly }));
    addToggle(card, "高危操作强制推送", cfg.highRiskForcePush, (highRiskForcePush) => saveConfig({ highRiskForcePush }));
    return card;
  }

  function renderWebhookPanel(cfg) {
    const card = panel("Webhook 降级通知", "普通群机器人只能单向通知，不能远程审批。", "fallback");
    addInput(card, "Webhook 地址", cfg.webhook, (webhook) => saveConfig({ webhook }));
    addInput(card, "安全关键词", cfg.webhookKeyword, (webhookKeyword) => saveConfig({ webhookKeyword }));
    addButtonRow(card, [["测试 Webhook", () => runCommandToast("feishu.testWebhook", {}, "Webhook 测试请求已发送")]]);
    return card;
  }

  function panel(title, desc, tone) {
    const card = document.createElement("div");
    card.className = `feishu-panel feishu-panel-${tone}`;
    const head = document.createElement("div");
    head.className = "feishu-panel-head";
    head.innerHTML = `<div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(desc)}</p></div>`;
    card.appendChild(head);
    return card;
  }

  function addToggle(parent, label, checked, onChange) {
    const row = field(label);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = !!checked;
    input.addEventListener("change", () => onChange(input.checked));
    row.appendChild(input);
    parent.appendChild(row);
  }

  function addInput(parent, label, value, onCommit, options = {}) {
    const row = field(label);
    const input = document.createElement("input");
    input.type = options.password ? "password" : (options.type || "text");
    input.value = value || "";
    input.placeholder = options.placeholder || "";
    input.addEventListener("change", () => onCommit(input.value));
    row.appendChild(input);
    parent.appendChild(row);
  }

  function addTextArea(parent, label, value, onCommit) {
    const row = field(label);
    const input = document.createElement("textarea");
    input.value = value || "";
    input.rows = 4;
    input.addEventListener("change", () => onCommit(input.value));
    row.appendChild(input);
    parent.appendChild(row);
  }

  function addSelect(parent, label, value, options, onCommit) {
    const row = field(label);
    const select = document.createElement("select");
    for (const option of options) {
      const el = document.createElement("option");
      el.value = option.value;
      el.textContent = option.label;
      if (option.value === value) el.selected = true;
      select.appendChild(el);
    }
    select.addEventListener("change", () => onCommit(select.value));
    row.appendChild(select);
    parent.appendChild(row);
  }

  function addButtonRow(parent, buttons) {
    const row = document.createElement("div");
    row.className = "feishu-button-row";
    for (const [label, onClick] of buttons) {
      const button = document.createElement("button");
      button.className = "secondary";
      button.textContent = label;
      button.addEventListener("click", onClick);
      row.appendChild(button);
    }
    parent.appendChild(row);
  }

  function field(label) {
    const row = document.createElement("label");
    row.className = "feishu-field";
    const span = document.createElement("span");
    span.textContent = label;
    row.appendChild(span);
    return row;
  }

  function runCommandToast(action, payload, okText) {
    return window.settingsAPI.command(action, payload).then((result) => {
      if (result && result.status === "ok") coreRef.ops.showToast(result.message || okText);
      else coreRef.ops.showToast((result && result.message) || "操作失败", { error: true });
    });
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
    }[ch]));
  }

  root.ClawdSettingsTabFeishu = {
    init(core) {
      core.tabs.feishu = { render };
    },
  };
})(globalThis);
