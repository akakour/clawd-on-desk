"use strict";

const { cloneCapabilities } = require("./types");

const REQUIRED_ADAPTER_METHODS = Object.freeze([
  "start",
  "stop",
  "sendMessage",
  "sendApprovalCard",
  "updateMessage",
  "onEvent",
  "testConnection",
]);

function normalizeAdapter(adapter) {
  if (!adapter || typeof adapter !== "object") {
    throw new TypeError("message adapter must be an object");
  }
  const platform = typeof adapter.platform === "string" ? adapter.platform.trim() : "";
  if (!platform) throw new Error("message adapter platform is required");
  for (const method of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new Error(`message adapter ${platform} missing method: ${method}`);
    }
  }
  adapter.platform = platform;
  adapter.capabilities = cloneCapabilities(adapter.capabilities);
  return adapter;
}

module.exports = {
  REQUIRED_ADAPTER_METHODS,
  normalizeAdapter,
};
