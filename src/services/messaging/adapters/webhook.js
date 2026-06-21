"use strict";

const https = require("node:https");
const http = require("node:http");
const { createSendResult } = require("../types");

const WEBHOOK_CAPABILITIES = Object.freeze({
  supportsInteractiveCard: false,
  supportsCardCallback: false,
  supportsCardUpdate: false,
  supportsTextCommand: false,
  supportsWebhookNotify: true,
  requiresOutboundOnlyConnection: true,
});

class WebhookAdapter {
  constructor(options = {}) {
    this.platform = options.platform || "webhook";
    this.capabilities = WEBHOOK_CAPABILITIES;
    this.request = options.request || defaultRequest;
    this.webhook = "";
  }

  async start(config = {}) {
    this.webhook = String(config.webhook || "").trim();
    if (!this.webhook) throw new Error("webhook url is required");
  }

  async stop() {}

  async sendMessage(message = {}) {
    if (!this.webhook) return createSendResult({ ok: false, platform: this.platform, error: new Error("webhook is not configured") });
    const body = JSON.stringify(buildWebhookPayload(message));
    try {
      const raw = await this.request(this.webhook, body);
      return createSendResult({ ok: true, platform: this.platform, raw });
    } catch (error) {
      return createSendResult({ ok: false, platform: this.platform, error });
    }
  }

  async sendApprovalCard() {
    return createSendResult({ ok: false, platform: this.platform, error: new Error("webhook does not support approval") });
  }

  async updateMessage() {
    return createSendResult({ ok: false, platform: this.platform, error: new Error("webhook does not support update") });
  }

  onEvent() { return () => {}; }

  async testConnection() {
    const result = await this.sendMessage({ text: "Clawd Webhook 测试消息" });
    return { ok: result.ok, platform: this.platform, error: result.error };
  }
}

function buildWebhookPayload(message = {}) {
  const text = message.text || message.summary || message.title || "Clawd通知";
  return {
    msg_type: "text",
    content: { text: String(text) },
  };
}

function defaultRequest(urlString, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const transport = url.protocol === "http:" ? http : https;
    const req = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port,
      path: `${url.pathname}${url.search}`,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
        else reject(new Error(`webhook returned ${res.statusCode}`));
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

module.exports = {
  WEBHOOK_CAPABILITIES,
  WebhookAdapter,
  buildWebhookPayload,
};
