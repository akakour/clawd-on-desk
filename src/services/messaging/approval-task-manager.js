"use strict";

const { APPROVAL_STATUS } = require("../../approval-flow");

class ApprovalTaskManager {
  constructor(options = {}) {
    this.maxTasks = Number.isInteger(options.maxTasks) && options.maxTasks > 0 ? options.maxTasks : 50;
    this.defaultTimeoutSeconds = Number.isFinite(options.defaultTimeoutSeconds) ? Number(options.defaultTimeoutSeconds) : 300;
    this.now = options.now || Date.now;
    this.setTimeout = options.setTimeout || setTimeout;
    this.clearTimeout = options.clearTimeout || clearTimeout;
    this.tasks = new Map();
    this.order = [];
  }

  add(task) {
    if (!task || typeof task !== "object") throw new TypeError("ApprovalTaskManager.add(task): task must be an object");
    const requestId = String(task.requestId || "").trim();
    if (!requestId) throw new Error("approval task requestId is required");
    if (this.tasks.has(requestId)) return this.tasks.get(requestId);
    while (this.order.length >= this.maxTasks) {
      const oldestId = this.order.shift();
      const oldest = this.tasks.get(oldestId);
      if (oldest) this.finish(oldestId, "deny", { source: "system", reason: "approval queue full" });
    }

    const createdAt = Number.isFinite(task.createdAt) ? task.createdAt : this.now();
    const timeoutSeconds = clampTimeout(task.timeoutSeconds, this.defaultTimeoutSeconds);
    const entry = {
      requestId,
      pid: Number.isFinite(task.pid) ? task.pid : null,
      resolver: typeof task.resolver === "function" ? task.resolver : null,
      rejecter: typeof task.rejecter === "function" ? task.rejecter : null,
      timeoutTimer: null,
      operationType: task.operationType || "unknown",
      filePath: task.filePath || "",
      command: task.command || "",
      projectPath: task.projectPath || "",
      createdAt,
      timeoutAt: createdAt + timeoutSeconds * 1000,
      timeoutSeconds,
      status: APPROVAL_STATUS.PENDING,
      feishuMessageId: task.feishuMessageId || "",
      localDialogId: task.localDialogId || "",
      raw: task.raw || null,
    };
    entry.timeoutTimer = this.setTimeout(() => {
      this.finish(requestId, "deny", { source: "system", status: APPROVAL_STATUS.TIMEOUT, reason: "approval timed out" });
    }, timeoutSeconds * 1000);
    this.tasks.set(requestId, entry);
    this.order.push(requestId);
    return entry;
  }

  get(requestId) {
    return this.tasks.get(requestId) || null;
  }

  list() {
    return this.order.map((id) => this.tasks.get(id)).filter(Boolean);
  }

  finish(requestId, action, options = {}) {
    const task = this.tasks.get(requestId);
    if (!task || task.status !== APPROVAL_STATUS.PENDING) return { ok: false, reason: "not-pending", task: task || null };
    const status = options.status || (action === "allow" ? APPROVAL_STATUS.ALLOWED : APPROVAL_STATUS.DENIED);
    task.status = status;
    if (task.timeoutTimer) {
      this.clearTimeout(task.timeoutTimer);
      task.timeoutTimer = null;
    }
    this.tasks.delete(requestId);
    this.order = this.order.filter((id) => id !== requestId);

    if (action === "allow" && task.resolver) task.resolver({ action: "allow", status, source: options.source || "unknown" });
    if (action !== "allow") {
      if (task.rejecter) task.rejecter({ action: "deny", status, source: options.source || "unknown", reason: options.reason || "" });
      else if (task.resolver) task.resolver({ action: "deny", status, source: options.source || "unknown", reason: options.reason || "" });
    }
    return { ok: true, task };
  }

  remove(requestId) {
    const task = this.tasks.get(requestId);
    if (!task) return false;
    if (task.timeoutTimer) this.clearTimeout(task.timeoutTimer);
    this.tasks.delete(requestId);
    this.order = this.order.filter((id) => id !== requestId);
    return true;
  }

  clear(action = "deny") {
    for (const id of [...this.order]) this.finish(id, action, { source: "system", reason: "manager cleared" });
  }

  size() {
    return this.tasks.size;
  }
}

function clampTimeout(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return Math.min(600, Math.max(60, Math.round(fallback || 300)));
  return Math.min(600, Math.max(60, Math.round(number)));
}

module.exports = {
  ApprovalTaskManager,
  clampTimeout,
};
