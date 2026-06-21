"use strict";

const { cloneCapabilities, isApprovalCapable } = require("./types");

class MessageAdapterRegistry {
  constructor() {
    this.adapters = new Map();
  }

  register(adapter) {
    if (!adapter || typeof adapter !== "object") {
      throw new TypeError("register(adapter): adapter must be an object");
    }
    const platform = typeof adapter.platform === "string" ? adapter.platform.trim() : "";
    if (!platform) {
      throw new Error("message adapter platform is required");
    }
    if (this.adapters.has(platform)) {
      throw new Error(`message adapter already registered: ${platform}`);
    }
    adapter.platform = platform;
    adapter.capabilities = cloneCapabilities(adapter.capabilities);
    this.adapters.set(platform, adapter);
    return adapter;
  }

  unregister(platform) {
    return this.adapters.delete(platform);
  }

  get(platform) {
    return this.adapters.get(platform) || null;
  }

  list() {
    return Array.from(this.adapters.values());
  }

  listApprovalCapable() {
    return this.list().filter((adapter) => isApprovalCapable(adapter.capabilities));
  }
}

module.exports = {
  MessageAdapterRegistry,
};
