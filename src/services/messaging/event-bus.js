"use strict";

class MessagingEventBus {
  constructor() {
    this.listeners = new Set();
  }

  subscribe(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("subscribe(listener): listener must be a function");
    }
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(event) {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn("Clawd: messaging event listener threw:", err && err.message);
      }
    }
  }

  clear() {
    this.listeners.clear();
  }
}

module.exports = {
  MessagingEventBus,
};
