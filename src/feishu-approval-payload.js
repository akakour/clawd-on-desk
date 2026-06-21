"use strict";

function normalizeRemoteApprovalDecision(value) {
  if (value === "allow") return { action: "allow" };
  if (value === "deny") return { action: "deny" };
  if (value && typeof value === "object") return normalizeRemoteApprovalDecision(value.action || value.behavior || value.decision);
  return null;
}

function buildApprovalCardPayload(payload = {}, config, requestId) {
  return {
    receiveId: config.receiveId,
    receiveIdType: config.receiveIdType,
    requestId,
    title: payload.title || "🔐 Claude权限申请通知",
    projectPath: payload.projectPath || payload.cwd || "",
    operationType: payload.operationType || payload.toolName || "unknown",
    filePath: payload.filePath || "",
    command: payload.command || "",
    detail: payload.detail || payload.description || "",
    riskLevel: payload.riskLevel || "medium",
    timeoutSeconds: payload.timeoutSeconds || 300,
  };
}

module.exports = {
  normalizeRemoteApprovalDecision,
  buildApprovalCardPayload,
};
