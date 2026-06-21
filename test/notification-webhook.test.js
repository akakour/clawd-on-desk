"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { buildNotificationMessage, isPushEventEnabled } = require("../src/services/messaging/notification-events");
const { WebhookAdapter, buildWebhookPayload } = require("../src/services/messaging/adapters/webhook");
const { MessagingService } = require("../src/services/messaging");

test("notification events honor configured filters", () => {
  assert.equal(isPushEventEnabled("agent_start", {}), true);
  assert.equal(isPushEventEnabled("agent_running", {}), false);
  assert.equal(isPushEventEnabled("agent_running", { pushEvents: ["agent_running"] }), true);
});

test("buildNotificationMessage renders success error and permission templates", () => {
  assert.match(buildNotificationMessage({ type: "agent_finish", duration: "1s" }).title, /完成/);
  assert.equal(buildNotificationMessage({ type: "agent_error", error: "boom" }).riskLevel, "high");
  assert.match(buildNotificationMessage({ type: "permission_request", operationType: "shell", command: "rm" }).summary, /shell/);
});

test("WebhookAdapter sends only text notifications", async () => {
  let request = null;
  const adapter = new WebhookAdapter({ request: async (url, body) => { request = { url, body }; return "ok"; } });
  await adapter.start({ webhook: "https://example.test/hook" });
  const result = await adapter.sendMessage({ title: "hello" });
  assert.equal(result.ok, true);
  assert.equal(request.url, "https://example.test/hook");
  assert.match(request.body, /hello/);
  const approval = await adapter.sendApprovalCard({ requestId: "r1" });
  assert.equal(approval.ok, false);
});

test("Webhook capability is not approval capable in messaging service", () => {
  const service = new MessagingService();
  service.registerAdapter(new WebhookAdapter({ request: async () => "ok" }));
  assert.equal(service.listApprovalCapableAdapters().length, 0);
});

test("buildWebhookPayload uses text shape", () => {
  assert.deepEqual(buildWebhookPayload({ text: "hi" }), { msg_type: "text", content: { text: "hi" } });
});
