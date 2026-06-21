"use strict";

const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { PLATFORM_FEISHU } = require("../../types");

class FeishuWorkerClient {
  constructor(options = {}) {
    this.workerPath = options.workerPath || path.join(__dirname, "worker.js");
    this.workerFactory = options.workerFactory || ((workerPath) => new Worker(workerPath));
    this.worker = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Set();
    this.statusHandlers = new Set();
  }

  start(config) {
    if (!this.worker) this.createWorker();
    return this.request("start", { config });
  }

  stop() {
    if (!this.worker) return Promise.resolve();
    return this.request("stop")
      .finally(() => this.destroyWorker());
  }

  sendMessage(message) {
    return this.request("sendMessage", { message });
  }

  sendApprovalCard(card) {
    return this.request("sendApprovalCard", { card });
  }

  updateMessage(update) {
    return this.request("updateMessage", { update });
  }

  onEvent(handler) {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onStatus(handler) {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  createWorker() {
    this.worker = this.workerFactory(this.workerPath);
    this.worker.on("message", (message) => this.handleWorkerMessage(message));
    this.worker.on("error", (error) => this.rejectAll(error));
    this.worker.on("exit", () => {
      this.rejectAll(new Error("Feishu worker exited"));
      this.worker = null;
    });
  }

  destroyWorker() {
    const worker = this.worker;
    this.worker = null;
    if (worker && typeof worker.terminate === "function") {
      worker.terminate();
    }
  }

  request(type, payload = {}) {
    if (!this.worker) this.createWorker();
    const id = `${Date.now()}-${this.nextId++}`;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, ...payload });
    });
  }

  handleWorkerMessage(message = {}) {
    if (message.type === "response" && message.id) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error || "Feishu worker request failed"));
      return;
    }
    if (message.type === "event") {
      for (const handler of this.eventHandlers) handler(message.event);
      return;
    }
    if (message.type === "status") {
      for (const handler of this.statusHandlers) handler({ platform: PLATFORM_FEISHU, status: message.status, detail: message.detail || {} });
    }
  }

  rejectAll(error) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}

module.exports = {
  FeishuWorkerClient,
};
