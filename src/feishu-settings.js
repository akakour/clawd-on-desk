"use strict";

const DEFAULT_FEISHU_SETTINGS = Object.freeze({
  enabled: false,
  notificationsEnabled: false,
  approvalEnabled: false,
  remoteCommandEnabled: false,
  highRiskCommandEnabled: false,
  brokerHeartbeatEnabled: false,
  appId: "",
  appSecret: "",
  appSecretEncrypted: "",
  receiveType: "private",
  openId: "",
  groupId: "",
  webhook: "",
  webhookKeyword: "",
  timeoutSeconds: 300,
  whiteList: [],
  pushEvents: ["agent_start", "agent_finish", "agent_error", "permission_request", "agent_stop"],
  pushReadOnly: false,
  highRiskForcePush: true,
});

const RECEIVE_TYPES = Object.freeze(["private", "group"]);
const PUSH_EVENTS = Object.freeze([
  "agent_start",
  "agent_running",
  "agent_finish",
  "agent_error",
  "permission_request",
  "idle_sleep",
  "agent_stop",
]);
const PUSH_EVENT_SET = new Set(PUSH_EVENTS);

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function trimString(value, maxLen = 512) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function cloneDefaultFeishuSettings() {
  return {
    ...DEFAULT_FEISHU_SETTINGS,
    whiteList: [...DEFAULT_FEISHU_SETTINGS.whiteList],
    pushEvents: [...DEFAULT_FEISHU_SETTINGS.pushEvents],
  };
}

function normalizeStringArray(value, { maxItemLen = 128, allowed = null } = {}) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const text = trimString(item, maxItemLen);
    if (!text || seen.has(text)) continue;
    if (allowed && !allowed.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function normalizeTimeoutSeconds(value, fallback = DEFAULT_FEISHU_SETTINGS.timeoutSeconds) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(600, Math.max(60, Math.round(number)));
}

function normalizeFeishuSettings(value, defaultsValue = DEFAULT_FEISHU_SETTINGS) {
  const defaults = isPlainObject(defaultsValue) ? defaultsValue : DEFAULT_FEISHU_SETTINGS;
  const out = {
    enabled: defaults.enabled === true,
    notificationsEnabled: defaults.notificationsEnabled === true,
    approvalEnabled: defaults.approvalEnabled === true,
    remoteCommandEnabled: defaults.remoteCommandEnabled === true,
    highRiskCommandEnabled: defaults.highRiskCommandEnabled === true,
    brokerHeartbeatEnabled: defaults.brokerHeartbeatEnabled === true,
    appId: trimString(defaults.appId, 128),
    appSecret: trimString(defaults.appSecret, 4096),
    appSecretEncrypted: trimString(defaults.appSecretEncrypted, 4096),
    receiveType: RECEIVE_TYPES.includes(defaults.receiveType) ? defaults.receiveType : DEFAULT_FEISHU_SETTINGS.receiveType,
    openId: trimString(defaults.openId, 128),
    groupId: trimString(defaults.groupId, 128),
    webhook: trimString(defaults.webhook, 2048),
    webhookKeyword: trimString(defaults.webhookKeyword, 128),
    timeoutSeconds: normalizeTimeoutSeconds(defaults.timeoutSeconds),
    whiteList: normalizeStringArray(defaults.whiteList, { maxItemLen: 128 }),
    pushEvents: normalizeStringArray(defaults.pushEvents, { maxItemLen: 64, allowed: PUSH_EVENT_SET }),
    pushReadOnly: defaults.pushReadOnly === true,
    highRiskForcePush: defaults.highRiskForcePush !== false,
  };
  if (!isPlainObject(value)) return out;

  for (const key of [
    "enabled",
    "notificationsEnabled",
    "approvalEnabled",
    "remoteCommandEnabled",
    "highRiskCommandEnabled",
    "brokerHeartbeatEnabled",
    "pushReadOnly",
    "highRiskForcePush",
  ]) {
    if (typeof value[key] === "boolean") out[key] = value[key];
  }
  for (const key of ["appId", "appSecret", "appSecretEncrypted", "openId", "groupId", "webhook", "webhookKeyword"]) {
    if (typeof value[key] === "string") out[key] = trimString(value[key], key === "webhook" ? 2048 : 4096);
  }
  if (typeof value.receiveType === "string" && RECEIVE_TYPES.includes(value.receiveType)) {
    out.receiveType = value.receiveType;
  }
  if (value.timeoutSeconds !== undefined) {
    out.timeoutSeconds = normalizeTimeoutSeconds(value.timeoutSeconds, out.timeoutSeconds);
  }
  if (Array.isArray(value.whiteList)) {
    out.whiteList = normalizeStringArray(value.whiteList, { maxItemLen: 128 });
  }
  if (out.openId && !out.whiteList.includes(out.openId)) {
    out.whiteList = [out.openId, ...out.whiteList];
  }
  if (Array.isArray(value.pushEvents)) {
    out.pushEvents = normalizeStringArray(value.pushEvents, { maxItemLen: 64, allowed: PUSH_EVENT_SET });
  }
  return out;
}

function validateFeishuSettings(value) {
  if (!isPlainObject(value)) {
    return { status: "error", message: "feishu must be a plain object" };
  }
  const allowed = new Set(Object.keys(DEFAULT_FEISHU_SETTINGS));
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) return { status: "error", message: `feishu.${key} is not supported` };
  }
  const normalized = normalizeFeishuSettings(value);
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") return { status: "error", message: "feishu.enabled must be a boolean" };
  for (const key of ["notificationsEnabled", "approvalEnabled", "remoteCommandEnabled", "highRiskCommandEnabled", "brokerHeartbeatEnabled", "pushReadOnly", "highRiskForcePush"]) {
    if (value[key] !== undefined && typeof value[key] !== "boolean") {
      return { status: "error", message: `feishu.${key} must be a boolean` };
    }
  }
  for (const key of ["appId", "appSecret", "appSecretEncrypted", "openId", "groupId", "webhook", "webhookKeyword"]) {
    if (value[key] !== undefined && typeof value[key] !== "string") {
      return { status: "error", message: `feishu.${key} must be a string` };
    }
  }
  if (value.receiveType !== undefined && !RECEIVE_TYPES.includes(value.receiveType)) {
    return { status: "error", message: "feishu.receiveType must be private|group" };
  }
  if (value.timeoutSeconds !== undefined && normalized.timeoutSeconds !== Number(value.timeoutSeconds)) {
    return { status: "error", message: "feishu.timeoutSeconds must be an integer between 60 and 600" };
  }
  if (value.whiteList !== undefined && !Array.isArray(value.whiteList)) {
    return { status: "error", message: "feishu.whiteList must be an array" };
  }
  if (value.pushEvents !== undefined && !Array.isArray(value.pushEvents)) {
    return { status: "error", message: "feishu.pushEvents must be an array" };
  }
  if (Array.isArray(value.pushEvents)) {
    for (const eventName of value.pushEvents) {
      if (!PUSH_EVENT_SET.has(eventName)) return { status: "error", message: `feishu.pushEvents contains unsupported event: ${eventName}` };
    }
  }
  return { status: "ok" };
}

module.exports = {
  DEFAULT_FEISHU_SETTINGS,
  PUSH_EVENTS,
  RECEIVE_TYPES,
  cloneDefaultFeishuSettings,
  normalizeFeishuSettings,
  validateFeishuSettings,
};
