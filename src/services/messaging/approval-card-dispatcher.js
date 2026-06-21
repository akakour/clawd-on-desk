"use strict";

class ApprovalCardDispatcher {
  constructor(options = {}) {
    this.messaging = options.messaging;
    this.platform = options.platform || "feishu";
    this.delayMs = Number.isFinite(options.delayMs) ? Number(options.delayMs) : 1000;
    this.setTimeout = options.setTimeout || setTimeout;
    this.clearTimeout = options.clearTimeout || clearTimeout;
    this.pendingReadBatches = new Map();
  }

  dispatch(card) {
    if (!card || typeof card !== "object") return Promise.resolve({ ok: false, error: new Error("approval card is required") });
    if (shouldBatchRead(card)) return this.enqueueRead(card);
    return this.sendNow(card);
  }

  enqueueRead(card) {
    const key = card.projectPath || "default";
    let batch = this.pendingReadBatches.get(key);
    if (!batch) {
      batch = { cards: [], promises: [], timer: null };
      this.pendingReadBatches.set(key, batch);
      batch.timer = this.setTimeout(() => this.flushReadBatch(key), this.delayMs);
    }
    batch.cards.push(card);
    return new Promise((resolve) => batch.promises.push(resolve));
  }

  flushReadBatch(key) {
    const batch = this.pendingReadBatches.get(key);
    if (!batch) return;
    this.pendingReadBatches.delete(key);
    const card = buildBatchCard(batch.cards);
    this.sendNow(card).then((result) => {
      for (const resolve of batch.promises) resolve(result);
    });
  }

  sendNow(card) {
    if (!this.messaging || typeof this.messaging.sendApprovalCard !== "function") {
      return Promise.resolve({ ok: false, error: new Error("messaging service is required") });
    }
    return this.messaging.sendApprovalCard(this.platform, card);
  }
}

function shouldBatchRead(card) {
  return card.pushReadOnly === true && card.operationType === "read" && card.forceIndependent !== true;
}

function buildBatchCard(cards) {
  const first = cards[0] || {};
  if (cards.length === 1) return first;
  return {
    title: "🔐 Claude批量只读权限申请",
    projectPath: first.projectPath || "",
    timeoutSeconds: first.timeoutSeconds,
    items: cards.map((card) => ({
      requestId: card.requestId,
      filePath: card.filePath,
      detail: card.detail,
    })),
  };
}

module.exports = {
  ApprovalCardDispatcher,
  shouldBatchRead,
  buildBatchCard,
};
