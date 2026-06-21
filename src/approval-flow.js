"use strict";

const { v4: uuidv4 } = require("uuid");

const APPROVAL_STATUS = Object.freeze({
  PENDING: "pending",
  ALLOWED: "allowed",
  DENIED: "denied",
  TIMEOUT: "timeout",
  NO_DECISION: "no-decision",
});

const APPROVAL_SOURCES = Object.freeze({
  LOCAL: "local",
  MESSAGING: "messaging",
  SYSTEM: "system",
});

function createRequestId({ pid = process.pid, now = Date.now() } = {}) {
  const pidPart = String(pid || process.pid).slice(0, 4);
  return `${uuidv4()}-${now}-${pidPart}`;
}

function normalizeApprovalDecision(decision) {
  const raw = typeof decision === "string" ? { behavior: decision } : decision;
  if (!raw || typeof raw !== "object") return null;
  const behavior = raw.behavior || raw.action || raw.decision;
  if (behavior === "allow") return { behavior: "allow", status: APPROVAL_STATUS.ALLOWED };
  if (behavior === "deny") return { behavior: "deny", status: APPROVAL_STATUS.DENIED, message: raw.message || raw.reason || "" };
  if (behavior === "no-decision") return { behavior: "no-decision", status: APPROVAL_STATUS.NO_DECISION, message: raw.message || "" };
  return null;
}

function createApprovalRequest(input = {}, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const timeoutSeconds = Number.isFinite(input.timeoutSeconds) ? Math.max(1, Number(input.timeoutSeconds)) : 300;
  return {
    requestId: input.requestId || createRequestId({ pid: input.pid, now }),
    pid: Number.isFinite(input.pid) ? input.pid : process.pid,
    sessionId: input.sessionId || "",
    agentId: input.agentId || "",
    operationType: input.operationType || input.toolName || "unknown",
    toolName: input.toolName || "",
    filePath: input.filePath || "",
    command: input.command || "",
    projectPath: input.projectPath || input.cwd || "",
    riskLevel: input.riskLevel || "medium",
    createdAt: now,
    timeoutAt: now + timeoutSeconds * 1000,
    timeoutSeconds,
    status: APPROVAL_STATUS.PENDING,
    source: input.source || "",
    raw: input.raw || null,
  };
}

function waitForApproval(request, options = {}) {
  const approval = {
    ...createApprovalRequest(request, options),
    sources: Array.isArray(options.sources) && options.sources.length
      ? [...options.sources]
      : [APPROVAL_SOURCES.LOCAL],
  };
  let settled = false;
  let timeoutTimer = null;

  const promise = new Promise((resolve) => {
    approval.resolve = (decision) => {
      if (settled) return false;
      const normalized = normalizeApprovalDecision(decision);
      if (!normalized) return false;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      approval.status = normalized.status;
      resolve({ ...normalized, requestId: approval.requestId });
      return true;
    };
    const timeoutMs = Math.max(0, approval.timeoutAt - approval.createdAt);
    if (timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        approval.status = APPROVAL_STATUS.TIMEOUT;
        resolve({ behavior: "deny", status: APPROVAL_STATUS.TIMEOUT, requestId: approval.requestId, message: "Approval timed out" });
      }, timeoutMs);
      approval.timeoutTimer = timeoutTimer;
    }
  });

  approval.promise = promise;
  return approval;
}

function resolveApprovalRequest(approval, decision) {
  if (!approval || typeof approval.resolve !== "function") return false;
  return approval.resolve(decision);
}

module.exports = {
  APPROVAL_STATUS,
  APPROVAL_SOURCES,
  createRequestId,
  normalizeApprovalDecision,
  createApprovalRequest,
  waitForApproval,
  resolveApprovalRequest,
};
