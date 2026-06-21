"use strict";

const { CONNECTION_STATES, PLATFORM_FEISHU } = require("../../types");
const { FeishuWorkerClient } = require("./worker-client");

const DEFAULT_RECONNECT_DELAYS_MS = Object.freeze([2000, 5000, 10000, 30000, 60000]);

class FeishuConnectionManager {
  constructor(options = {}) {
    this.client = options.client || new FeishuWorkerClient(options.workerOptions);
    this.reconnectDelaysMs = Array.isArray(options.reconnectDelaysMs) && options.reconnectDelaysMs.length
      ? options.reconnectDelaysMs
      : DEFAULT_RECONNECT_DELAYS_MS;
    this.setTimeout = options.setTimeout || setTimeout;
    this.clearTimeout = options.clearTimeout || clearTimeout;
    this.status = CONNECTION_STATES.DISCONNECTED;
    this.config = null;
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
    this.statusHandlers = new Set();
    this.eventHandlers = new Set();
    this.stopped = true;

    this.client.onStatus((status) => this.handleStatus(status));
    this.client.onEvent((event) => this.emitEvent(event));
  }

  async start(config) {
    this.config = config;
    this.stopped = false;
    this.reconnectAttempt = 0;
    this.setStatus(CONNECTION_STATES.CONNECTING);
    try {
      await this.client.start(config);
    } catch (error) {
      this.setStatus(CONNECTION_STATES.ERROR, { message: error && error.message ? error.message : String(error) });
      this.scheduleReconnect();
      throw error;
    }
  }

  async stop() {
    this.stopped = true;
    if (this.reconnectTimer) {
      this.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.client.stop();
    this.setStatus(CONNECTION_STATES.DISCONNECTED);
  }

  onStatus(handler) {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  onEvent(handler) {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  handleStatus(status = {}) {
    this.setStatus(status.status, status.detail || {});
    if (status.status === CONNECTION_STATES.ONLINE) {
      this.reconnectAttempt = 0;
    }
    if (!this.stopped && (status.status === CONNECTION_STATES.ERROR || status.status === CONNECTION_STATES.DISCONNECTED)) {
      this.scheduleReconnect();
    }
  }

  scheduleReconnect() {
    if (this.stopped || this.reconnectTimer || !this.config) return false;
    const delay = this.reconnectDelaysMs[Math.min(this.reconnectAttempt, this.reconnectDelaysMs.length - 1)];
    this.reconnectAttempt += 1;
    this.reconnectTimer = this.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped) return;
      this.start(this.config).catch(() => {});
    }, delay);
    return true;
  }

  setStatus(status, detail = {}) {
    if (!status) return;
    this.status = status;
    const payload = { platform: PLATFORM_FEISHU, status, detail };
    for (const handler of this.statusHandlers) {
      try { handler(payload); } catch (err) { console.warn("Clawd: Feishu status handler threw:", err && err.message); }
    }
  }

  emitEvent(event) {
    for (const handler of this.eventHandlers) {
      try { handler(event); } catch (err) { console.warn("Clawd: Feishu event handler threw:", err && err.message); }
    }
  }
}

module.exports = {
  DEFAULT_RECONNECT_DELAYS_MS,
  FeishuConnectionManager,
};
