"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { ApprovalTaskManager } = require("../src/services/messaging/approval-task-manager");
const { ApprovalCallbackHandler } = require("../src/services/messaging/approval-callback-handler");
const { EVENT_TYPES } = require("../src/services/messaging");
const { parseCardActionEvent } = require("../src/services/messaging/adapters/feishu/event-parser");

test("ApprovalCallbackHandler resolves allow callbacks for whitelisted users", () => {
  let resolved = null;
  const manager = new ApprovalTaskManager({ setTimeout() { return 1; }, clearTimeout() {} });
  manager.add({ requestId: "r1", resolver: (value) => { resolved = value; } });
  const handler = new ApprovalCallbackHandler({ taskManager: manager, isAllowedOperator: (id) => id === "ou_1" });

  const response = handler.handle({ eventType: EVENT_TYPES.BUTTON_ACTION, platform: "feishu", requestId: "r1", action: "allow", operatorId: "ou_1" });
  assert.equal(response.toast.type, "success");
  assert.equal(resolved.action, "allow");
  assert.equal(manager.size(), 0);
});

test("ApprovalCallbackHandler rejects missing parameters", () => {
  const handler = new ApprovalCallbackHandler({ taskManager: new ApprovalTaskManager() });
  const response = handler.handle({ eventType: EVENT_TYPES.BUTTON_ACTION, platform: "feishu" });
  assert.equal(response.toast.type, "error");
});

test("ApprovalCallbackHandler blocks non-whitelisted users", () => {
  let unauthorized = false;
  const manager = new ApprovalTaskManager({ setTimeout() { return 1; }, clearTimeout() {} });
  manager.add({ requestId: "r1", resolver: () => {} });
  const handler = new ApprovalCallbackHandler({
    taskManager: manager,
    isAllowedOperator: () => false,
    onUnauthorized: () => { unauthorized = true; },
  });
  const response = handler.handle({ eventType: EVENT_TYPES.BUTTON_ACTION, platform: "feishu", requestId: "r1", action: "deny", operatorId: "ou_bad" });
  assert.equal(response.toast.type, "error");
  assert.equal(unauthorized, true);
  assert.equal(manager.size(), 1);
});

test("ApprovalCallbackHandler reports expired requests", () => {
  const handler = new ApprovalCallbackHandler({ taskManager: new ApprovalTaskManager(), isAllowedOperator: () => true });
  const response = handler.handle({ eventType: EVENT_TYPES.BUTTON_ACTION, platform: "feishu", requestId: "missing", action: "allow", operatorId: "ou_1" });
  assert.equal(response.toast.type, "info");
});

test("Feishu parser and callback handler work together", () => {
  let resolved = null;
  const manager = new ApprovalTaskManager({ setTimeout() { return 1; }, clearTimeout() {} });
  manager.add({ requestId: "r1", resolver: (value) => { resolved = value; } });
  const handler = new ApprovalCallbackHandler({ taskManager: manager, isAllowedOperator: (id) => id === "ou_1" });
  const event = parseCardActionEvent({ action: { value: JSON.stringify({ requestId: "r1", action: "deny" }) }, operator: { open_id: "ou_1" } });
  const response = handler.handle(event);
  assert.equal(response.toast.type, "success");
  assert.equal(resolved.action, "deny");
});
