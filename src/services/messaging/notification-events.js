"use strict";

const PUSH_EVENT_DEFAULTS = Object.freeze({
  agent_start: true,
  agent_running: false,
  agent_finish: true,
  agent_error: true,
  permission_request: true,
  idle_sleep: false,
  agent_stop: true,
});

function isPushEventEnabled(eventName, settings = {}) {
  const configured = Array.isArray(settings.pushEvents) ? settings.pushEvents : null;
  if (configured) return configured.includes(eventName);
  return PUSH_EVENT_DEFAULTS[eventName] === true;
}

function buildNotificationMessage(event = {}) {
  const type = event.type || event.eventName || "unknown";
  if (type === "agent_finish") {
    return { type: "status", title: "🟢 AI任务完成", summary: event.summary || "任务执行成功", duration: event.duration || "", riskLevel: "low" };
  }
  if (type === "agent_error") {
    return { type: "status", title: "🔴 AI任务报错", summary: event.summary || "任务执行失败", detail: event.detail || event.error || "", riskLevel: "high" };
  }
  if (type === "permission_request") {
    return {
      type: "status",
      title: "🔐 Claude权限申请",
      summary: `${event.operationType || "unknown"}: ${event.filePath || event.command || event.detail || "-"}`,
      detail: event.projectPath || "",
      riskLevel: event.riskLevel || "medium",
    };
  }
  if (type === "agent_stop") {
    return { type: "status", title: "🟠 AI任务已终止", summary: event.summary || "任务被终止", riskLevel: "medium" };
  }
  return { type: "status", title: "Clawd通知", summary: event.summary || type, detail: event.detail || "", riskLevel: "low" };
}

module.exports = {
  PUSH_EVENT_DEFAULTS,
  isPushEventEnabled,
  buildNotificationMessage,
};
