"use strict";

const http = require("http");
const { getRuntimePaths } = require("./runtime-paths");
const { readAccessToken, readRuntimeInfo } = require("./singleton");

class LocalBrokerClient {
  constructor(options = {}) {
    this.paths = options.paths || getRuntimePaths(options);
    this.timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 5000;
    this.endpoint = options.endpoint || "";
    this.token = options.token || "";
  }

  reloadRuntime() {
    const info = readRuntimeInfo(this.paths) || {};
    this.endpoint = info.endpoint || this.endpoint;
    this.token = readAccessToken(this.paths) || this.token;
    return info;
  }

  async health() {
    this.reloadRuntime();
    if (!this.endpoint) return { ok: false, error: "broker endpoint is unavailable" };
    return this.request("GET", "/health", null, { auth: false });
  }

  async configure(config) {
    return this.request("POST", "/configure", { config });
  }

  async requestApproval(payload, options = {}) {
    if (options.signal && options.signal.aborted) return null;
    const response = await this.request("POST", "/approval/request", { payload }, { signal: options.signal, timeoutMs: payload && payload.timeoutSeconds ? (payload.timeoutSeconds * 1000 + 5000) : undefined });
    return response && response.ok ? response.decision : null;
  }

  async localApprovalResolved(payload) {
    return this.request("POST", "/approval/local-resolved", { payload });
  }

  async sendNotification(message) {
    return this.request("POST", "/notification/send", { message });
  }

  async testConnection() {
    return this.request("POST", "/feishu/test-connection", {});
  }

  async getMyOpenId() {
    return this.request("POST", "/feishu/open-id", {});
  }

  async shutdown() {
    return this.request("POST", "/shutdown", {});
  }

  async request(method, pathname, body, options = {}) {
    this.reloadRuntime();
    if (!this.endpoint) throw new Error("broker endpoint is unavailable");
    if (options.auth !== false && !this.token) throw new Error("broker token is unavailable");
    const url = new URL(pathname, this.endpoint);
    const payload = body ? JSON.stringify(body) : "";
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : this.timeoutMs;
    return new Promise((resolve, reject) => {
      const req = http.request({
        method,
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          ...(options.auth === false ? {} : { authorization: `Bearer ${this.token}` }),
        },
        timeout: timeoutMs,
      }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = {};
          try { data = text ? JSON.parse(text) : {}; } catch (err) { return reject(err); }
          if (res.statusCode >= 400) return reject(new Error(data.error || `broker request failed: ${res.statusCode}`));
          resolve(data);
        });
      });
      req.on("timeout", () => req.destroy(new Error("broker request timed out")));
      req.on("error", reject);
      if (options.signal) {
        options.signal.addEventListener("abort", () => req.destroy(new Error("broker request aborted")), { once: true });
      }
      if (payload) req.write(payload);
      req.end();
    });
  }
}

module.exports = {
  LocalBrokerClient,
};
