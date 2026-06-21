"use strict";

const lark = require("@larksuiteoapi/node-sdk");
const {
  PLATFORM_FEISHU,
  createSendResult,
} = require("../../types");
const { renderApprovalCard, renderApprovalResultCard, renderStatusMessage, renderTextMessage } = require("./card-renderer");
const { parseCardActionEvent, parseMessageReceiveEvent } = require("./event-parser");

const FEISHU_CAPABILITIES = Object.freeze({
  supportsInteractiveCard: true,
  supportsCardCallback: true,
  supportsCardUpdate: true,
  supportsTextCommand: true,
  supportsWebhookNotify: true,
  requiresOutboundOnlyConnection: true,
});

function normalizeConfig(config = {}) {
  return {
    appId: String(config.appId || "").trim(),
    appSecret: String(config.appSecret || "").trim(),
    receiveId: String(config.receiveId || config.openId || config.groupId || "").trim(),
    receiveIdType: String(config.receiveIdType || (config.groupId ? "chat_id" : "open_id")).trim(),
  };
}

class FeishuAdapter {
  constructor(options = {}) {
    this.platform = PLATFORM_FEISHU;
    this.capabilities = FEISHU_CAPABILITIES;
    this.lark = options.lark || lark;
    this.client = options.client || null;
    this.wsClient = options.wsClient || null;
    this.eventHandlers = new Set();
    this.config = null;
    this.cardUpdateSequence = 0;
  }

  async start(config = {}) {
    const normalized = normalizeConfig(config);
    if (!normalized.appId || !normalized.appSecret) {
      throw new Error("Feishu appId and appSecret are required");
    }
    this.config = normalized;
    this.client = this.client || new this.lark.Client({
      appId: normalized.appId,
      appSecret: normalized.appSecret,
      appType: this.lark.AppType.SelfBuild,
      domain: this.lark.Domain.Feishu,
    });
    this.wsClient = this.wsClient || new this.lark.WSClient({
      appId: normalized.appId,
      appSecret: normalized.appSecret,
    });
    const eventDispatcher = new this.lark.EventDispatcher({});
    eventDispatcher.register({
      "card.action.trigger": async (data) => {
        this.emitEvent(parseCardActionEvent(data));
        return { toast: { type: "success", content: "已处理" } };
      },
    });
    eventDispatcher.register({
      "im.message.receive_v1": async (data) => {
        this.emitEvent(parseMessageReceiveEvent(data));
      },
    });
    this.wsClient.start({ eventDispatcher });
  }

  async stop() {
    if (this.wsClient && typeof this.wsClient.stop === "function") {
      await this.wsClient.stop();
    }
    this.wsClient = null;
    this.client = null;
  }

  async sendMessage(message = {}) {
    const content = message.type === "text"
      ? renderTextMessage(message)
      : (message.type === "status" ? renderStatusMessage(message) : (message.content || message));
    return this.createMessage({
      receiveId: message.receiveId,
      receiveIdType: message.receiveIdType,
      msgType: message.msgType || (message.type === "text" ? "text" : "interactive"),
      content,
    });
  }

  async sendApprovalCard(card = {}) {
    return this.createMessage({
      receiveId: card.receiveId,
      receiveIdType: card.receiveIdType,
      msgType: "interactive",
      content: renderApprovalCard(card),
    });
  }

  async updateMessage(update = {}) {
    if (!this.client || !update.messageId) {
      return createSendResult({ ok: false, platform: this.platform, error: new Error("Feishu messageId is required") });
    }
    try {
      const card = update.content || update.card || renderApprovalResultCard(update);
      const cardkit = this.client.cardkit && this.client.cardkit.v1 && this.client.cardkit.v1.card;
      if (cardkit && typeof cardkit.idConvert === "function" && typeof cardkit.update === "function") {
        const converted = await cardkit.idConvert({ data: { message_id: update.messageId } });
        const cardId = converted && converted.data && converted.data.card_id;
        if (cardId) {
          const result = await cardkit.update({
            path: { card_id: cardId },
            data: {
              card: { type: "card_json", data: JSON.stringify(card) },
              sequence: ++this.cardUpdateSequence,
            },
          });
          return createSendResult({ ok: true, platform: this.platform, messageId: update.messageId, raw: result && result.data });
        }
      }
      const payload = {
        path: { message_id: update.messageId },
        data: { content: JSON.stringify(card) },
      };
      const api = this.client.im && this.client.im.message;
      const method = api && typeof api.patch === "function" ? api.patch : api.update;
      if (typeof method !== "function") {
        return createSendResult({ ok: false, platform: this.platform, error: new Error("Feishu message update API is unavailable") });
      }
      const result = await method.call(api, payload);
      return createSendResult({ ok: true, platform: this.platform, messageId: update.messageId, raw: result && result.data });
    } catch (error) {
      return createSendResult({ ok: false, platform: this.platform, error });
    }
  }

  onEvent(handler) {
    if (typeof handler !== "function") {
      throw new TypeError("FeishuAdapter.onEvent(handler): handler must be a function");
    }
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  async testConnection() {
    const result = await this.sendMessage({
      type: "text",
      title: "Clawd 飞书连接测试",
      text: "如果你看到这条消息，说明 Clawd 已经可以通过飞书机器人发送消息。",
    });
    return result && result.ok
      ? { ...result, message: "飞书测试消息已发送" }
      : result;
  }

  async getMyOpenId() {
    if (!this.client || !this.client.contact || !this.client.contact.user || typeof this.client.contact.user.me !== "function") {
      return { ok: false, error: new Error("Feishu contact.user.me API is unavailable") };
    }
    try {
      const result = await this.client.contact.user.me({});
      const data = result && result.data;
      return { ok: true, openId: data && (data.open_id || data.openId), raw: data };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async createMessage({ receiveId, receiveIdType, msgType, content }) {
    if (!this.client) {
      return createSendResult({ ok: false, platform: this.platform, error: new Error("Feishu client is not started") });
    }
    const finalReceiveId = receiveId || (this.config && this.config.receiveId);
    if (!finalReceiveId) {
      return createSendResult({ ok: false, platform: this.platform, error: new Error("Feishu receiveId is required") });
    }
    try {
      const result = await this.client.im.message.create({
        params: { receive_id_type: receiveIdType || (this.config && this.config.receiveIdType) || "open_id" },
        data: {
          receive_id: finalReceiveId,
          msg_type: msgType,
          content: typeof content === "string" ? content : JSON.stringify(content || {}),
        },
      });
      return createSendResult({
        ok: true,
        platform: this.platform,
        messageId: result && result.data && result.data.message_id,
        raw: result && result.data,
      });
    } catch (error) {
      return createSendResult({ ok: false, platform: this.platform, error });
    }
  }

  emitEvent(event) {
    for (const handler of this.eventHandlers) {
      try {
        handler(event);
      } catch (err) {
        console.warn("Clawd: Feishu event handler threw:", err && err.message);
      }
    }
  }
}

module.exports = {
  FEISHU_CAPABILITIES,
  FeishuAdapter,
  normalizeConfig,
};
