"use strict";

const { EVENT_TYPES } = require("./types");

const LOW_RISK_COMMANDS = new Set(["status", "log", "show", "hide", "sleep", "wake", "restart"]);
const HIGH_RISK_COMMANDS = new Set(["stop", "approveall", "denyall"]);

class RemoteCommandHandler {
  constructor(options = {}) {
    this.isAllowedOperator = options.isAllowedOperator || (() => false);
    this.highRiskEnabled = options.highRiskEnabled || (() => false);
    this.actions = options.actions || {};
    this.messaging = options.messaging || null;
    this.platform = options.platform || "feishu";
    this.confirmations = new Map();
    this.now = options.now || Date.now;
    this.setTimeout = options.setTimeout || setTimeout;
    this.clearTimeout = options.clearTimeout || clearTimeout;
    this.confirmTtlMs = Number.isFinite(options.confirmTtlMs) ? options.confirmTtlMs : 3 * 60 * 1000;
    this.audit = options.audit || (() => {});
  }

  async handleEvent(event) {
    if (!event || event.eventType !== EVENT_TYPES.TEXT_MESSAGE) return null;
    if (!this.isAllowedOperator(event.operatorId, event)) {
      this.audit({ action: "command", operator: event.operatorId, result: "failed", detail: "unauthorized" });
      return this.reply(event, "无权限执行该指令");
    }
    const command = parseCommand(event.text);
    if (!command) return null;
    if (LOW_RISK_COMMANDS.has(command.name)) return this.execute(command, event);
    if (HIGH_RISK_COMMANDS.has(command.name)) return this.requestHighRiskConfirmation(command, event);
    return this.reply(event, `未知指令：${command.name}`);
  }

  async execute(command, event) {
    const action = this.actions[command.name];
    let result;
    if (typeof action === "function") result = await action(command, event);
    else result = { ok: false, text: `${command.name}: 未实现` };
    const text = result && result.text ? result.text : (result && result.ok ? "执行成功" : "执行失败");
    this.audit({ action: "command", operator: event.operatorId, result: result && result.ok ? "success" : "failed", detail: command.name });
    return this.reply(event, text);
  }

  async requestHighRiskConfirmation(command, event) {
    if (!this.highRiskEnabled()) return this.reply(event, "高危指令已禁用");
    const id = `${event.operatorId}:${command.name}:${this.now()}`;
    const timer = this.setTimeout(() => this.confirmations.delete(id), this.confirmTtlMs);
    this.confirmations.set(id, { id, command, event, timer, createdAt: this.now() });
    return this.reply(event, `⚠️ 确认执行 ${command.name}？此操作不可撤销。确认ID：${id}`);
  }

  async confirm(id, operatorId) {
    const entry = this.confirmations.get(id);
    if (!entry) return { ok: false, text: "确认已过期或不存在" };
    if (entry.event.operatorId !== operatorId) return { ok: false, text: "只能由发起人确认该指令" };
    this.confirmations.delete(id);
    if (entry.timer) this.clearTimeout(entry.timer);
    return this.execute(entry.command, entry.event);
  }

  reply(event, text) {
    if (!this.messaging || typeof this.messaging.sendMessage !== "function") {
      return Promise.resolve({ ok: false, text });
    }
    return this.messaging.sendMessage(this.platform, {
      type: "text",
      text,
      receiveId: event.operatorId,
      receiveIdType: "open_id",
    });
  }
}

function parseCommand(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/\s+/);
  return { name: parts[0].toLowerCase(), args: parts.slice(1), raw: trimmed };
}

module.exports = {
  LOW_RISK_COMMANDS,
  HIGH_RISK_COMMANDS,
  RemoteCommandHandler,
  parseCommand,
};
