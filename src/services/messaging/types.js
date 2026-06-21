"use strict";

const PLATFORM_FEISHU = "feishu";

const MESSAGE_TYPES = Object.freeze({
  TEXT: "text",
  MARKDOWN: "markdown",
  STATUS: "status",
  APPROVAL_CARD: "approval_card",
  CONFIRMATION_CARD: "confirmation_card",
});

const EVENT_TYPES = Object.freeze({
  BUTTON_ACTION: "button_action",
  TEXT_MESSAGE: "text_message",
  CONNECTION_STATUS: "connection_status",
  SEND_FAILURE: "send_failure",
});

const CONNECTION_STATES = Object.freeze({
  DISCONNECTED: "disconnected",
  CONNECTING: "connecting",
  ONLINE: "online",
  ERROR: "error",
});

const APPROVAL_ACTIONS = Object.freeze({
  ALLOW: "allow",
  DENY: "deny",
});

const DEFAULT_CAPABILITIES = Object.freeze({
  supportsInteractiveCard: false,
  supportsCardCallback: false,
  supportsCardUpdate: false,
  supportsTextCommand: false,
  supportsWebhookNotify: false,
  requiresOutboundOnlyConnection: false,
});

function cloneCapabilities(capabilities = {}) {
  return {
    ...DEFAULT_CAPABILITIES,
    ...capabilities,
  };
}

function isApprovalCapable(capabilities) {
  const normalized = cloneCapabilities(capabilities);
  return normalized.supportsInteractiveCard === true && normalized.supportsCardCallback === true;
}

function createSendResult({ ok = false, platform = "", messageId = "", raw = null, error = null } = {}) {
  return { ok, platform, messageId, raw, error };
}

function createPlatformEvent({
  platform,
  eventType,
  requestId = "",
  action = "",
  operatorId = "",
  text = "",
  chatId = "",
  rawEvent = null,
  receiveTime = Date.now(),
} = {}) {
  return {
    platform,
    eventType,
    requestId,
    action,
    operatorId,
    text,
    chatId,
    rawEvent,
    receiveTime,
  };
}

module.exports = {
  PLATFORM_FEISHU,
  MESSAGE_TYPES,
  EVENT_TYPES,
  CONNECTION_STATES,
  APPROVAL_ACTIONS,
  DEFAULT_CAPABILITIES,
  cloneCapabilities,
  isApprovalCapable,
  createSendResult,
  createPlatformEvent,
};
