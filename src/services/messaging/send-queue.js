"use strict";

class MessagingSendQueue {
  constructor({ maxRetries = 3, maxPerMinute = 10, now = () => Date.now() } = {}) {
    this.maxRetries = Math.max(0, Number(maxRetries) || 0);
    this.maxPerMinute = Math.max(1, Number(maxPerMinute) || 10);
    this.now = now;
    this.queue = [];
    this.sentAt = [];
    this.running = false;
  }

  enqueue(sendFn) {
    if (typeof sendFn !== "function") {
      return Promise.reject(new TypeError("enqueue(sendFn): sendFn must be a function"));
    }
    return new Promise((resolve) => {
      this.queue.push({ sendFn, attempts: 0, resolve });
      this.drain();
    });
  }

  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        if (!this.canSendNow()) break;
        const item = this.queue.shift();
        const result = await this.runItem(item);
        item.resolve(result);
      }
    } finally {
      this.running = false;
    }
  }

  canSendNow() {
    const cutoff = this.now() - 60 * 1000;
    this.sentAt = this.sentAt.filter((time) => time >= cutoff);
    return this.sentAt.length < this.maxPerMinute;
  }

  async runItem(item) {
    let lastError = null;
    while (item.attempts <= this.maxRetries) {
      item.attempts += 1;
      try {
        const result = await item.sendFn();
        this.sentAt.push(this.now());
        return result;
      } catch (err) {
        lastError = err;
      }
    }
    return { ok: false, error: lastError };
  }
}

module.exports = {
  MessagingSendQueue,
};
