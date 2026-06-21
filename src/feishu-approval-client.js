"use strict";

const { LocalBrokerClient, LocalBrokerSupervisor } = require("./services/broker");
const { buildApprovalCardPayload, normalizeRemoteApprovalDecision } = require("./feishu-approval-payload");

class FeishuApprovalClient {
  constructor(config = {}, options = {}) {
    this.config = normalizeConfig(config);
    this.supervisor = options.supervisor || null;
    this.client = options.client || new LocalBrokerClient(options.clientOptions);
  }

  isEnabled() {
    return !!(this.config.enabled && this.config.appId && this.config.appSecret && this.config.receiveId);
  }

  async ensureStarted() {
    if (!this.isEnabled()) return false;
    if (this.supervisor && typeof this.supervisor.ensureRunning === "function") {
      this.client = await this.supervisor.ensureRunning();
    }
    if (this.client && typeof this.client.configure === "function") {
      await this.client.configure(this.config);
    }
    return true;
  }

  async stop() {
    if (this.supervisor && typeof this.supervisor.stop === "function") this.supervisor.stop();
  }

  async requestApproval(payload, options = {}) {
    if (!this.isEnabled()) return null;
    try {
      await this.ensureStarted();
      if (!this.client || typeof this.client.requestApproval !== "function") return null;
      const requestPayload = {
        timeoutSeconds: this.config.timeoutSeconds,
        ...payload,
      };
      const decision = await this.client.requestApproval(requestPayload, options);
      const normalized = normalizeRemoteApprovalDecision(decision);
      return normalized ? normalized.action : null;
    } catch {
      return null;
    }
  }

  async localApprovalResolved(payload = {}) {
    if (!this.isEnabled()) return { ok: false, reason: "disabled" };
    try {
      await this.ensureStarted();
      if (!this.client || typeof this.client.localApprovalResolved !== "function") return { ok: false, reason: "unsupported" };
      return this.client.localApprovalResolved(payload);
    } catch (error) {
      return { ok: false, error };
    }
  }
}

function createFeishuApprovalClient(config = {}, options = {}) {
  return new FeishuApprovalClient(config, {
    ...options,
    supervisor: options.supervisor || new LocalBrokerSupervisor(options.supervisorOptions),
  });
}

function normalizeConfig(config = {}) {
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
    receiveType: String(config.receiveType || "private"),
    receiveIdType: String(config.receiveIdType || (config.receiveType === "group" ? "chat_id" : "open_id")),
    timeoutSeconds: Number.isFinite(Number(config.timeoutSeconds)) ? Number(config.timeoutSeconds) : 300,
    whiteList: Array.isArray(config.whiteList) ? config.whiteList : [],
  };
}

module.exports = {
  FeishuApprovalClient,
  createFeishuApprovalClient,
  normalizeConfig,
  buildApprovalCardPayload,
};
