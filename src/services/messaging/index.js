"use strict";

const { MessageAdapterRegistry } = require("./adapter-registry");
const { normalizeAdapter } = require("./adapter-contract");
const { MessagingEventBus } = require("./event-bus");
const { MessagingSendQueue } = require("./send-queue");
const types = require("./types");

class MessagingService {
  constructor(options = {}) {
    this.registry = options.registry || new MessageAdapterRegistry();
    this.events = options.events || new MessagingEventBus();
    this.queue = options.queue || new MessagingSendQueue(options.queueOptions);
  }

  registerAdapter(adapter) {
    const normalized = this.registry.register(normalizeAdapter(adapter));
    normalized.onEvent((event) => this.events.publish(event));
    return normalized;
  }

  onEvent(listener) {
    return this.events.subscribe(listener);
  }

  getAdapter(platform) {
    return this.registry.get(platform);
  }

  listAdapters() {
    return this.registry.list();
  }

  listApprovalCapableAdapters() {
    return this.registry.listApprovalCapable();
  }

  sendMessage(platform, message) {
    const adapter = this.requireAdapter(platform);
    return this.queue.enqueue(() => adapter.sendMessage(message));
  }

  sendApprovalCard(platform, card) {
    const adapter = this.requireAdapter(platform);
    if (!types.isApprovalCapable(adapter.capabilities)) {
      return Promise.resolve({ ok: false, platform, error: new Error(`${platform} does not support approval cards`) });
    }
    return this.queue.enqueue(() => adapter.sendApprovalCard(card));
  }

  updateMessage(platform, update) {
    const adapter = this.requireAdapter(platform);
    if (adapter.capabilities.supportsCardUpdate !== true) {
      return Promise.resolve({ ok: false, platform, error: new Error(`${platform} does not support message updates`) });
    }
    return this.queue.enqueue(() => adapter.updateMessage(update));
  }

  requireAdapter(platform) {
    const adapter = this.registry.get(platform);
    if (!adapter) throw new Error(`message adapter not registered: ${platform}`);
    return adapter;
  }
}

module.exports = {
  MessagingService,
  MessageAdapterRegistry,
  MessagingEventBus,
  MessagingSendQueue,
  normalizeAdapter,
  ...types,
};
