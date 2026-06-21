"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MessagingService,
  MESSAGE_TYPES,
  EVENT_TYPES,
  createPlatformEvent,
  isApprovalCapable,
} = require("../src/services/messaging");

function createAdapter(platform, capabilities = {}) {
  const handlers = [];
  return {
    platform,
    capabilities,
    start: async () => {},
    stop: async () => {},
    sendMessage: async (message) => ({ ok: true, platform, message }),
    sendApprovalCard: async (card) => ({ ok: true, platform, card }),
    updateMessage: async (update) => ({ ok: true, platform, update }),
    onEvent(handler) { handlers.push(handler); },
    testConnection: async () => ({ ok: true, platform }),
    emit(event) { handlers.forEach((handler) => handler(event)); },
  };
}

test("messaging exports common message and event models", () => {
  assert.equal(MESSAGE_TYPES.TEXT, "text");
  assert.equal(MESSAGE_TYPES.APPROVAL_CARD, "approval_card");
  const event = createPlatformEvent({ platform: "feishu", eventType: EVENT_TYPES.BUTTON_ACTION, requestId: "r1" });
  assert.equal(event.platform, "feishu");
  assert.equal(event.requestId, "r1");
  assert.equal(event.eventType, EVENT_TYPES.BUTTON_ACTION);
});

test("approval capability requires interactive card and callback", () => {
  assert.equal(isApprovalCapable({ supportsInteractiveCard: true, supportsCardCallback: true }), true);
  assert.equal(isApprovalCapable({ supportsWebhookNotify: true }), false);
});

test("messaging service registers adapters and gates approval sends", async () => {
  const service = new MessagingService();
  service.registerAdapter(createAdapter("webhook", { supportsWebhookNotify: true }));
  service.registerAdapter(createAdapter("feishu", { supportsInteractiveCard: true, supportsCardCallback: true }));

  assert.equal(service.listAdapters().length, 2);
  assert.deepEqual(service.listApprovalCapableAdapters().map((adapter) => adapter.platform), ["feishu"]);

  const denied = await service.sendApprovalCard("webhook", { requestId: "r1" });
  assert.equal(denied.ok, false);

  const sent = await service.sendApprovalCard("feishu", { requestId: "r1" });
  assert.equal(sent.ok, true);
  assert.equal(sent.card.requestId, "r1");
});

test("messaging service keeps adapter runtime state after registration", async () => {
  const service = new MessagingService();
  const adapter = createAdapter("feishu", { supportsInteractiveCard: true, supportsCardCallback: true });
  adapter.client = null;
  adapter.start = async () => { adapter.client = { ready: true }; };
  adapter.sendMessage = async () => ({ ok: !!adapter.client, ready: adapter.client && adapter.client.ready });

  service.registerAdapter(adapter);
  await adapter.start();

  const sent = await service.sendMessage("feishu", { type: "text" });
  assert.equal(sent.ok, true);
  assert.equal(sent.ready, true);
});

test("messaging service publishes normalized adapter events", () => {
  const service = new MessagingService();
  const adapter = createAdapter("feishu", { supportsInteractiveCard: true, supportsCardCallback: true });
  service.registerAdapter(adapter);

  let seen = null;
  service.onEvent((event) => { seen = event; });
  adapter.emit(createPlatformEvent({ platform: "feishu", eventType: EVENT_TYPES.TEXT_MESSAGE, text: "status" }));

  assert.equal(seen.platform, "feishu");
  assert.equal(seen.text, "status");
});
