"use strict";

const {
  PLATFORM_FEISHU,
  EVENT_TYPES,
  APPROVAL_ACTIONS,
  createPlatformEvent,
} = require("../../types");

function parseMaybeJson(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function getOperatorId(operator) {
  if (!operator || typeof operator !== "object") return "";
  return operator.open_id
    || (operator.operator_id && operator.operator_id.open_id)
    || operator.user_id
    || (operator.operator_id && operator.operator_id.user_id)
    || "";
}

function parseCardActionEvent(data, options = {}) {
  const event = (data && data.event) || data || {};
  const action = event.action || (data && data.action) || {};
  const value = parseMaybeJson(action.value);
  const requestId = String(value.requestId || value.request_id || "").trim();
  const actionType = String(value.action || "").trim();
  const operatorId = getOperatorId(event.operator || (data && data.operator));

  return createPlatformEvent({
    platform: PLATFORM_FEISHU,
    eventType: EVENT_TYPES.BUTTON_ACTION,
    requestId,
    action: actionType === APPROVAL_ACTIONS.ALLOW || actionType === APPROVAL_ACTIONS.DENY ? actionType : "",
    operatorId,
    rawEvent: options.includeRaw === false ? null : data,
    receiveTime: options.receiveTime || Date.now(),
  });
}

function parseMessageReceiveEvent(data, options = {}) {
  const event = (data && data.event) || data || {};
  const message = event.message || {};
  const content = parseMaybeJson(message.content);
  const senderId = message.sender && message.sender.sender_id;
  return createPlatformEvent({
    platform: PLATFORM_FEISHU,
    eventType: EVENT_TYPES.TEXT_MESSAGE,
    text: String(content.text || ""),
    operatorId: (senderId && senderId.open_id) || "",
    chatId: message.chat_id || "",
    rawEvent: options.includeRaw === false ? null : data,
    receiveTime: options.receiveTime || Date.now(),
  });
}

module.exports = {
  parseMaybeJson,
  getOperatorId,
  parseCardActionEvent,
  parseMessageReceiveEvent,
};
