"use strict";

class ApprovalSyncService {
  constructor(options = {}) {
    this.messaging = options.messaging || null;
    this.platform = options.platform || "feishu";
    this.log = options.log || (() => {});
  }

  closeLocalDialog(task, result = {}) {
    const bubble = task && (task.bubble || task.localDialog);
    if (bubble && !bubble.isDestroyed && bubble.webContents && typeof bubble.webContents.send === "function") {
      bubble.webContents.send("permission-hide", result);
      return true;
    }
    if (bubble && typeof bubble.isDestroyed === "function" && !bubble.isDestroyed() && bubble.webContents && typeof bubble.webContents.send === "function") {
      bubble.webContents.send("permission-hide", result);
      return true;
    }
    if (task && task.localDialogId && typeof task.closeLocalDialog === "function") {
      task.closeLocalDialog(task.localDialogId, result);
      return true;
    }
    return false;
  }

  updateRemoteCard(task, event = {}) {
    if (!this.messaging || typeof this.messaging.updateMessage !== "function") {
      return Promise.resolve({ ok: false, error: new Error("messaging service is required") });
    }
    const messageId = task && task.feishuMessageId;
    if (!messageId) return Promise.resolve({ ok: false, error: new Error("feishuMessageId is required") });
    const update = {
      messageId,
      requestId: task.requestId,
      action: event.action,
      status: task.status,
      operatorId: event.operatorId,
      operatorName: event.operatorName,
      time: event.time,
    };
    return this.messaging.updateMessage(this.platform, update).then((result) => {
      if (!result || result.ok === false) {
        this.log("approval remote card update failed", {
          requestId: update.requestId,
          messageId,
          action: update.action,
          status: update.status,
          error: result && result.error,
          raw: result && result.raw,
        });
      } else {
        this.log("approval remote card updated", {
          requestId: update.requestId,
          messageId,
          action: update.action,
          status: update.status,
        });
      }
      return result;
    }).catch((error) => {
      this.log("approval remote card update threw", { requestId: update.requestId, messageId, error });
      return { ok: false, error };
    });
  }

  handleRemoteResolved(task, event = {}) {
    this.closeLocalDialog(task, { source: event.platform || this.platform, action: event.action, requestId: task && task.requestId });
  }

  handleLocalResolved(task, result = {}) {
    return this.updateRemoteCard(task, { ...result, time: result.time || new Date().toLocaleString() });
  }
}

module.exports = {
  ApprovalSyncService,
};
