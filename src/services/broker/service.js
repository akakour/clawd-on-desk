"use strict";

const { EventEmitter } = require("events");
const { MessagingService, PLATFORM_FEISHU, EVENT_TYPES } = require("../messaging");
const { ApprovalTaskManager } = require("../messaging/approval-task-manager");
const { ApprovalCallbackHandler } = require("../messaging/approval-callback-handler");
const { RemoteCommandHandler } = require("../messaging/remote-command-handler");
const { ApprovalSyncService } = require("../messaging/approval-sync");
const { FeishuAdapter } = require("../messaging/adapters/feishu");
const { FeishuAuditLogger, isAllowedOpenId } = require("../../feishu-security");
const { buildApprovalCardPayload } = require("../../feishu-approval-payload");

class LocalBrokerService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.messaging = options.messaging || new MessagingService(options.messagingOptions);
    this.taskManager = options.taskManager || new ApprovalTaskManager(options.taskOptions);
    this.audit = options.audit || new FeishuAuditLogger(options.auditOptions);
    this.approvalSync = options.approvalSync || new ApprovalSyncService({ messaging: this.messaging, platform: PLATFORM_FEISHU, log: (message, detail) => this.log(message, detail) });
    this.FeishuAdapter = options.FeishuAdapter || FeishuAdapter;
    this.config = normalizeBrokerConfig(options.config || {});
    this.adapter = null;
    this.started = false;
    this.starting = null;
    this.heartbeatTimer = null;
    this.heartbeatIntervalMs = Number.isFinite(options.heartbeatIntervalMs) ? Number(options.heartbeatIntervalMs) : 10 * 60 * 1000;
    this.setInterval = options.setInterval || setInterval;
    this.clearInterval = options.clearInterval || clearInterval;
    this.status = {
      connectionState: "offline",
      startedAt: null,
      lastError: "",
    };

    this.callbackHandler = new ApprovalCallbackHandler({
      taskManager: this.taskManager,
      isAllowedOperator: (operatorId) => isAllowedOpenId(operatorId, this.config.whiteList),
      onResolved: (task, event) => this.handleApprovalResolved(task, event),
      onUnauthorized: (event) => this.audit.append({ action: "approval", operator: event.operatorId, result: "failed", detail: "unauthorized", source: event.platform }),
      log: (message, detail) => this.log(message, detail),
    });
    this.commandHandler = new RemoteCommandHandler({
      isAllowedOperator: (operatorId) => isAllowedOpenId(operatorId, this.config.whiteList),
      highRiskEnabled: () => this.config.highRiskCommandEnabled === true,
      messaging: this.messaging,
      platform: PLATFORM_FEISHU,
      actions: options.commandActions || {},
      audit: (entry) => this.audit.append({ ...entry, source: PLATFORM_FEISHU }),
    });
    this.messaging.onEvent((event) => this.handleMessagingEvent(event));
  }

  configure(config = {}) {
    const next = normalizeBrokerConfig(config);
    const shouldRestart = this.started && feishuConnectionKey(this.config) !== feishuConnectionKey(next);
    this.config = next;
    if (shouldRestart) return this.restart();
    if (!isFeishuStartable(next)) {
      if (this.started || this.adapter) return this.stop().then(() => {
        this.status.connectionState = "disabled";
        return this.getStatus();
      });
      this.stopHeartbeat();
      this.status.connectionState = "disabled";
      return Promise.resolve(this.getStatus());
    }
    return this.start().then((status) => {
      this.reconcileHeartbeat();
      return status;
    });
  }

  async start(config) {
    if (config) this.config = normalizeBrokerConfig(config);
    if (this.started) return this.getStatus();
    if (this.starting) return this.starting;
    this.starting = this.startFeishuIfEnabled().finally(() => { this.starting = null; });
    return this.starting;
  }

  async restart() {
    await this.sendLifecycleStatus("restarting");
    await this.stop({ notify: false });
    const status = await this.start();
    await this.sendLifecycleStatus("restarted");
    return status;
  }

  async stop(options = {}) {
    if (options.notify !== false) await this.sendLifecycleStatus("stopping");
    this.stopHeartbeat();
    this.taskManager.clear("deny");
    if (this.adapter && typeof this.adapter.stop === "function") {
      try { await this.adapter.stop(); } catch (err) { this.log("adapter stop failed", err); }
    }
    if (this.messaging.registry && typeof this.messaging.registry.unregister === "function") {
      this.messaging.registry.unregister(PLATFORM_FEISHU);
    }
    this.adapter = null;
    this.started = false;
    this.status.connectionState = "offline";
    this.emit("status", this.getStatus());
  }

  async startFeishuIfEnabled() {
    if (!isFeishuStartable(this.config)) {
      this.started = false;
      this.status.connectionState = "disabled";
      return this.getStatus();
    }
    this.adapter = new this.FeishuAdapter();
    this.messaging.registerAdapter(this.adapter);
    try {
      await this.adapter.start({
        appId: this.config.appId,
        appSecret: this.config.appSecret,
        receiveId: this.config.receiveId,
        receiveIdType: this.config.receiveIdType,
      });
      this.started = true;
      this.status = { connectionState: "online", startedAt: this.status.startedAt || new Date().toISOString(), lastError: "" };
      this.reconcileHeartbeat();
    } catch (err) {
      this.started = false;
      this.status.connectionState = "error";
      this.status.lastError = err && err.message ? err.message : String(err || "unknown error");
      this.log("feishu adapter start failed", err);
    }
    this.emit("status", this.getStatus());
    return this.getStatus();
  }

  async requestApproval(payload = {}, options = {}) {
    if (!this.isApprovalEnabled()) return null;
    await this.start();
    if (!this.started) return null;
    const requestId = String(payload.requestId || payload.id || `feishu-${Date.now()}-${process.pid}`).trim();
    if (!requestId) return null;
    const card = buildApprovalCardPayload(payload, this.config, requestId);

    return new Promise((resolve) => {
      const signal = options.signal;
      let done = false;
      const finish = (decision) => {
        if (done) return;
        done = true;
        if (signal && onAbort) signal.removeEventListener("abort", onAbort);
        resolve(normalizeDecision(decision));
      };
      function onAbort() {
        finish(null);
      }
      if (signal) {
        if (signal.aborted) return finish(null);
        signal.addEventListener("abort", onAbort, { once: true });
      }
      const task = this.taskManager.add({
        ...payload,
        requestId,
        resolver: (result) => finish(result && result.action ? result.action : "allow"),
        rejecter: () => finish("deny"),
        timeoutSeconds: payload.timeoutSeconds || this.config.timeoutSeconds,
        raw: payload,
      });
      this.messaging.sendApprovalCard(PLATFORM_FEISHU, card).then((result) => {
        if (result && result.ok && result.messageId) task.feishuMessageId = result.messageId;
        if (!result || !result.ok) {
          this.taskManager.remove(requestId);
          finish(null);
        }
      }).catch((err) => {
        this.log("approval card send failed", err);
        this.taskManager.remove(requestId);
        finish(null);
      });
    });
  }

  async resolveLocalApproval(payload = {}) {
    const requestId = String(payload.requestId || payload.id || "").trim();
    const action = payload.action === "deny" ? "deny" : "allow";
    if (!requestId) return { ok: false, reason: "requestId-required" };
    const task = this.taskManager.get(requestId);
    if (!task) return { ok: false, reason: "not-found" };
    const result = this.taskManager.finish(requestId, action, {
      source: payload.source || "local",
      reason: "local approval resolved",
    });
    if (!result.ok) return result;
    this.handleApprovalResolved(result.task, {
      platform: payload.source || "local",
      action,
      operatorId: payload.operatorId || "local",
      operatorName: payload.operatorName || "本地审批",
      time: payload.time || new Date().toLocaleString(),
    });
    return { ok: true, requestId, action };
  }

  async sendNotification(message = {}) {
    if (!this.config.enabled || !this.config.notificationsEnabled) return { ok: false, reason: "disabled" };
    await this.start();
    if (!this.started) return { ok: false, reason: "not-started" };
    return this.messaging.sendMessage(PLATFORM_FEISHU, {
      ...message,
      receiveId: message.receiveId || this.config.receiveId,
      receiveIdType: message.receiveIdType || this.config.receiveIdType,
    });
  }

  async testConnection() {
    await this.start();
    if (this.adapter && typeof this.adapter.testConnection === "function") return this.adapter.testConnection();
    return { ok: false, platform: PLATFORM_FEISHU, error: new Error(this.status.lastError || "Feishu adapter is not started") };
  }

  async getMyOpenId() {
    await this.start();
    if (this.adapter && typeof this.adapter.getMyOpenId === "function") return this.adapter.getMyOpenId();
    return { ok: false, error: new Error("Feishu adapter is not started") };
  }

  handleMessagingEvent(event) {
    if (!event) return;
    if (event.eventType === EVENT_TYPES.BUTTON_ACTION) {
      this.callbackHandler.handle(event);
      return;
    }
    if (event.eventType === EVENT_TYPES.TEXT_MESSAGE && this.config.remoteCommandEnabled) {
      this.commandHandler.handleEvent(event).catch((err) => this.log("remote command failed", err));
    }
  }

  async sendLifecycleStatus(kind) {
    if (!this.started || !this.adapter || !isFeishuStartable(this.config)) return null;
    const copy = lifecycleStatusCopy(kind);
    if (!copy) return null;
    try {
      return await this.messaging.sendMessage(PLATFORM_FEISHU, {
        type: "status",
        title: copy.title,
        summary: copy.summary,
        detail: copy.detail,
        riskLevel: "low",
      });
    } catch (err) {
      this.log("lifecycle notification failed", err);
      return null;
    }
  }

  reconcileHeartbeat() {
    if (!this.started || this.config.brokerHeartbeatEnabled !== true) {
      this.stopHeartbeat();
      return;
    }
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = this.setInterval(() => {
      this.sendLifecycleStatus("heartbeat").catch((err) => this.log("heartbeat failed", err));
    }, this.heartbeatIntervalMs);
    if (this.heartbeatTimer && typeof this.heartbeatTimer.unref === "function") this.heartbeatTimer.unref();
  }

  stopHeartbeat() {
    if (!this.heartbeatTimer) return;
    this.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  handleApprovalResolved(task, event) {
    this.audit.append({
      requestId: task.requestId,
      action: event.action === "allow" ? "approve" : "deny",
      operator: event.operatorId,
      result: "success",
      detail: task.operationType || "approval",
      source: event.platform,
    });
    if (this.approvalSync && typeof this.approvalSync.updateRemoteCard === "function") {
      this.approvalSync.updateRemoteCard(task, {
        ...event,
        time: event.time || new Date().toLocaleString(),
      }).catch((err) => this.log("approval card processed update failed", err));
    }
    this.emit("approval-resolved", { task, event });
  }

  isApprovalEnabled() {
    return !!(this.config.enabled && this.config.approvalEnabled && this.config.appId && this.config.appSecret && this.config.receiveId);
  }

  getStatus() {
    return {
      ok: this.status.connectionState === "online" || this.status.connectionState === "disabled",
      enabled: this.config.enabled,
      approvalEnabled: this.config.approvalEnabled,
      notificationsEnabled: this.config.notificationsEnabled,
      remoteCommandEnabled: this.config.remoteCommandEnabled,
      brokerHeartbeatEnabled: this.config.brokerHeartbeatEnabled,
      heartbeatActive: !!this.heartbeatTimer,
      connectionState: this.status.connectionState,
      started: this.started,
      pendingApprovals: this.taskManager.size(),
      startedAt: this.status.startedAt,
      lastError: this.status.lastError,
    };
  }

  log(message, detail) {
    this.emit("log", { message, detail });
  }
}

function normalizeBrokerConfig(config = {}) {
  const receiveId = config.receiveId || config.openId || config.groupId || "";
  return {
    enabled: config.enabled === true,
    approvalEnabled: config.approvalEnabled === true,
    notificationsEnabled: config.notificationsEnabled === true,
    remoteCommandEnabled: config.remoteCommandEnabled === true,
    highRiskCommandEnabled: config.highRiskCommandEnabled === true,
    brokerHeartbeatEnabled: config.brokerHeartbeatEnabled === true,
    appId: String(config.appId || "").trim(),
    appSecret: String(config.appSecret || "").trim(),
    receiveId: String(receiveId || "").trim(),
    receiveIdType: String(config.receiveIdType || (config.receiveType === "group" ? "chat_id" : "open_id")),
    receiveType: String(config.receiveType || "private"),
    timeoutSeconds: Number.isFinite(Number(config.timeoutSeconds)) ? Number(config.timeoutSeconds) : 300,
    whiteList: Array.isArray(config.whiteList) ? config.whiteList : [],
  };
}

function feishuConnectionKey(config = {}) {
  return JSON.stringify({ appId: config.appId, appSecret: config.appSecret, receiveId: config.receiveId, receiveIdType: config.receiveIdType, enabled: config.enabled, approvalEnabled: config.approvalEnabled, notificationsEnabled: config.notificationsEnabled, remoteCommandEnabled: config.remoteCommandEnabled });
}

function isFeishuStartable(config = {}) {
  return !!(
    config.enabled
    && config.appId
    && config.appSecret
    && config.receiveId
    && (config.approvalEnabled || config.notificationsEnabled || config.remoteCommandEnabled || config.brokerHeartbeatEnabled)
  );
}

function lifecycleStatusCopy(kind) {
  if (kind === "stopping") {
    return { title: "Clawd broker 状态", summary: "broker 正在停止", detail: "本地飞书连接即将断开。" };
  }
  if (kind === "restarting") {
    return { title: "Clawd broker 状态", summary: "broker 正在重启", detail: "本地飞书连接将短暂断开并重新连接。" };
  }
  if (kind === "restarted") {
    return { title: "Clawd broker 状态", summary: "broker 已重启", detail: "本地飞书连接已按新配置恢复。" };
  }
  if (kind === "heartbeat") {
    return { title: "Clawd broker 心跳", summary: "broker 正常运行", detail: "本地飞书连接保持在线。" };
  }
  return null;
}

function normalizeDecision(decision) {
  if (decision === "allow") return "allow";
  if (decision === "deny") return "deny";
  if (decision && typeof decision === "object") return normalizeDecision(decision.action || decision.behavior || decision.decision);
  return null;
}

module.exports = {
  LocalBrokerService,
  normalizeBrokerConfig,
};
