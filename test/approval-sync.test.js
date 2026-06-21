"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { ApprovalSyncService } = require("../src/services/messaging/approval-sync");

test("ApprovalSyncService closes local permission bubble", () => {
  let sent = null;
  const service = new ApprovalSyncService();
  const task = {
    requestId: "r1",
    bubble: {
      isDestroyed: () => false,
      webContents: { send: (channel, payload) => { sent = { channel, payload }; } },
    },
  };
  assert.equal(service.closeLocalDialog(task, { action: "allow" }), true);
  assert.equal(sent.channel, "permission-hide");
  assert.equal(sent.payload.action, "allow");
});

test("ApprovalSyncService updates remote card through messaging layer", async () => {
  let updateCall = null;
  const service = new ApprovalSyncService({
    messaging: {
      updateMessage: async (platform, update) => {
        updateCall = { platform, update };
        return { ok: true };
      },
    },
  });
  const result = await service.updateRemoteCard({ requestId: "r1", feishuMessageId: "m1", status: "allowed" }, { action: "allow", operatorId: "ou" });
  assert.equal(result.ok, true);
  assert.equal(updateCall.platform, "feishu");
  assert.equal(updateCall.update.messageId, "m1");
  assert.equal(updateCall.update.operatorId, "ou");
});

test("ApprovalSyncService logs failed remote card updates", async () => {
  const logs = [];
  const error = new Error("field validation failed");
  error.code = 400;
  const service = new ApprovalSyncService({
    log: (message, detail) => logs.push({ message, detail }),
    messaging: { updateMessage: async () => ({ ok: false, error }) },
  });
  const result = await service.updateRemoteCard({ requestId: "r1", feishuMessageId: "m1", status: "allowed" }, { action: "allow" });
  assert.equal(result.ok, false);
  assert.equal(logs[0].message, "approval remote card update failed");
  assert.equal(logs[0].detail.requestId, "r1");
  assert.equal(logs[0].detail.messageId, "m1");
  assert.equal(logs[0].detail.error, error);
});

test("ApprovalSyncService reports missing remote message id", async () => {
  const service = new ApprovalSyncService({ messaging: { updateMessage: async () => ({ ok: true }) } });
  const result = await service.updateRemoteCard({ requestId: "r1" }, { action: "deny" });
  assert.equal(result.ok, false);
});
