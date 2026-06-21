"use strict";

const { createApprovalRequest } = require("./approval-flow");

function pickString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function pickNumber(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0) return Math.floor(number);
  }
  return null;
}

function inferOperationType(toolName, toolInput = {}) {
  const name = String(toolName || "");
  if (/bash|shell|terminal|exec|command/i.test(name)) return "shell";
  if (/write|edit|patch|update|create/i.test(name)) return "write";
  if (/read|grep|glob|ls|search/i.test(name)) return "read";
  if (toolInput && typeof toolInput === "object") {
    if (toolInput.command) return "shell";
    if (toolInput.file_path || toolInput.path) return "read";
  }
  return "unknown";
}

function inferRiskLevel(operationType, toolName, toolInput = {}) {
  if (operationType === "shell") return "high";
  if (operationType === "write") return "high";
  const name = String(toolName || "");
  if (/delete|remove|rm|kill|stop/i.test(name)) return "high";
  if (toolInput && typeof toolInput === "object" && typeof toolInput.command === "string") {
    if (/\brm\b|\bkill\b|\bsudo\b|>|\bmv\b/.test(toolInput.command)) return "high";
  }
  return "medium";
}

function buildApprovalRequestFromPermission(permEntry = {}, options = {}) {
  const toolInput = permEntry.toolInput && typeof permEntry.toolInput === "object" ? permEntry.toolInput : {};
  const operationType = options.operationType || inferOperationType(permEntry.toolName, toolInput);
  return createApprovalRequest({
    requestId: permEntry.requestId,
    pid: pickNumber(permEntry.sourcePid, permEntry.agentPid, permEntry.pid),
    sessionId: pickString(permEntry.sessionId),
    agentId: pickString(permEntry.agentId),
    toolName: pickString(permEntry.toolName),
    operationType,
    filePath: pickString(permEntry.filePath, toolInput.file_path, toolInput.path),
    command: pickString(permEntry.command, toolInput.command),
    projectPath: pickString(permEntry.projectPath, permEntry.cwd, toolInput.cwd),
    riskLevel: options.riskLevel || inferRiskLevel(operationType, permEntry.toolName, toolInput),
    timeoutSeconds: options.timeoutSeconds,
    source: options.source || "permission",
    raw: options.includeRaw === false ? null : permEntry,
  }, options);
}

module.exports = {
  pickString,
  pickNumber,
  inferOperationType,
  inferRiskLevel,
  buildApprovalRequestFromPermission,
};
