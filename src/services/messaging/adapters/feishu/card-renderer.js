"use strict";

function renderApprovalCard(card = {}) {
  if (Array.isArray(card.items) && card.items.length > 0) return renderBatchApprovalCard(card);
  return renderSingleApprovalCard(card);
}

function renderSingleApprovalCard(card = {}) {
  const requestId = String(card.requestId || "");
  const title = card.title || "🔐 Claude权限申请通知";
  const projectPath = card.projectPath || "-";
  const detail = card.detail || card.command || card.filePath || "-";
  const operationType = card.operationType || "unknown";
  const riskLevel = normalizeRiskLevel(card.riskLevel);
  const timeoutSeconds = Number.isFinite(card.timeoutSeconds) ? Number(card.timeoutSeconds) : 300;

  return baseCard(title, [
    detailBlock([
      `**项目路径**：${projectPath}`,
      `**操作类型**：${operationType}`,
      `**风险等级**：${riskLabel(riskLevel)}`,
      `**操作详情**：${detail}`,
      `**请求ID**：\`${requestId}\``,
      `**超时时间**：${timeoutSeconds}s`,
    ]),
    actionBlock(requestId),
  ], riskLevel);
}

function renderBatchApprovalCard(card = {}) {
  const title = card.title || "🔐 Claude批量只读权限申请";
  const projectPath = card.projectPath || "-";
  const timeoutSeconds = Number.isFinite(card.timeoutSeconds) ? Number(card.timeoutSeconds) : 300;
  const elements = [detailBlock([`**项目路径**：${projectPath}`, `**超时时间**：${timeoutSeconds}s`])];
  for (const item of card.items) {
    const requestId = String(item.requestId || "");
    elements.push(detailBlock([
      `**文件**：${item.filePath || item.detail || "-"}`,
      `**请求ID**：\`${requestId}\``,
    ]));
    elements.push(actionBlock(requestId));
  }
  return baseCard(title, elements, "medium");
}

function renderApprovalResultCard(update = {}) {
  const approved = update.action === "allow" || update.status === "allowed";
  const title = approved ? "✅ Claude权限申请已批准" : "❌ Claude权限申请已拒绝";
  const operator = update.operatorName || update.operatorId || "未知用户";
  const time = update.time || new Date().toLocaleString();
  return baseCard(title, [
    detailBlock([
      `**处理人**：${operator}`,
      `**处理结果**：${approved ? "同意" : "拒绝"}`,
      `**处理时间**：${time}`,
      update.requestId ? `**请求ID**：\`${update.requestId}\`` : "",
    ].filter(Boolean)),
  ], approved ? "low" : "high");
}

function renderStatusMessage(message = {}) {
  const title = message.title || "Clawd通知";
  const lines = [];
  if (message.summary) lines.push(String(message.summary));
  if (message.duration) lines.push(`**耗时**：${message.duration}`);
  if (message.detail) lines.push(`**详情**：${message.detail}`);
  return baseCard(title, [detailBlock(lines.length ? lines : [String(message.text || "")])], message.riskLevel || "low");
}

function renderTextMessage(message = {}) {
  return { text: String(message.text || "") };
}

function baseCard(title, elements, riskLevel = "medium") {
  return {
    config: { wide_screen_mode: true },
    header: {
      template: headerTemplate(riskLevel),
      title: { tag: "plain_text", content: title },
    },
    elements,
  };
}

function detailBlock(lines) {
  return {
    tag: "div",
    text: { tag: "lark_md", content: lines.filter(Boolean).join("\n") },
  };
}

function actionBlock(requestId) {
  return {
    tag: "action",
    actions: [
      {
        tag: "button",
        text: { tag: "plain_text", content: "✅ 同意 Allow" },
        type: "primary",
        value: { requestId, action: "allow" },
      },
      {
        tag: "button",
        text: { tag: "plain_text", content: "❌ 拒绝 Deny" },
        type: "danger",
        value: { requestId, action: "deny" },
      },
    ],
  };
}

function normalizeRiskLevel(value) {
  return ["low", "medium", "high"].includes(value) ? value : "medium";
}

function riskLabel(value) {
  if (value === "high") return "🔴高危";
  if (value === "low") return "🟢低危";
  return "🟡中危";
}

function headerTemplate(value) {
  if (value === "high") return "red";
  if (value === "low") return "green";
  return "orange";
}

module.exports = {
  renderApprovalCard,
  renderApprovalResultCard,
  renderStatusMessage,
  renderTextMessage,
  renderSingleApprovalCard,
  renderBatchApprovalCard,
};
