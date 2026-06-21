"use strict";

const APP_EVENT_TYPES = Object.freeze({
  AGENT_START: "agent_start",
  AGENT_RUNNING: "agent_running",
  AGENT_FINISH: "agent_finish",
  AGENT_ERROR: "agent_error",
  AGENT_STOP: "agent_stop",
  PERMISSION_REQUEST: "permission_request",
  APPROVAL_RESULT: "approval_result",
  REMOTE_COMMAND: "remote_command",
  IDLE_SLEEP: "idle_sleep",
});

class AppEventBus {
  constructor() {
    this.listeners = new Map();
    this.anyListeners = new Set();
  }

  on(type, listener) {
    if (typeof type !== "string" || !type) {
      throw new TypeError("AppEventBus.on(type, listener): type must be a non-empty string");
    }
    if (typeof listener !== "function") {
      throw new TypeError("AppEventBus.on(type, listener): listener must be a function");
    }
    const listeners = this.listeners.get(type) || new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
    return () => listeners.delete(listener);
  }

  onAny(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("AppEventBus.onAny(listener): listener must be a function");
    }
    this.anyListeners.add(listener);
    return () => this.anyListeners.delete(listener);
  }

  emit(type, payload = {}) {
    const event = normalizeAppEvent(type, payload);
    const listeners = this.listeners.get(event.type) || [];
    for (const listener of listeners) invokeListener(listener, event);
    for (const listener of this.anyListeners) invokeListener(listener, event);
    return event;
  }

  clear() {
    this.listeners.clear();
    this.anyListeners.clear();
  }
}

function invokeListener(listener, event) {
  try {
    listener(event);
  } catch (err) {
    console.warn("Clawd: app event listener threw:", err && err.message);
  }
}

function normalizeAppEvent(type, payload = {}) {
  return {
    type,
    timestamp: Number.isFinite(payload.timestamp) ? payload.timestamp : Date.now(),
    requestId: typeof payload.requestId === "string" ? payload.requestId : "",
    agentId: typeof payload.agentId === "string" ? payload.agentId : "",
    sessionId: typeof payload.sessionId === "string" ? payload.sessionId : "",
    projectPath: typeof payload.projectPath === "string" ? payload.projectPath : "",
    operationType: typeof payload.operationType === "string" ? payload.operationType : "",
    filePath: typeof payload.filePath === "string" ? payload.filePath : "",
    command: typeof payload.command === "string" ? payload.command : "",
    riskLevel: typeof payload.riskLevel === "string" ? payload.riskLevel : "",
    source: typeof payload.source === "string" ? payload.source : "",
    status: typeof payload.status === "string" ? payload.status : "",
    detail: payload.detail == null ? null : payload.detail,
    raw: payload.raw == null ? null : payload.raw,
  };
}

function createAppEventBus() {
  return new AppEventBus();
}

module.exports = {
  APP_EVENT_TYPES,
  AppEventBus,
  createAppEventBus,
  normalizeAppEvent,
};
