"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { FeishuAdapter, normalizeConfig } = require("../src/services/messaging/adapters/feishu");
const { parseCardActionEvent, parseMessageReceiveEvent } = require("../src/services/messaging/adapters/feishu/event-parser");
const { EVENT_TYPES } = require("../src/services/messaging");

test("normalizeConfig chooses open_id by default and chat_id for group", () => {
  assert.deepEqual(normalizeConfig({ appId: " a ", appSecret: " s ", openId: " ou " }), {
    appId: "a",
    appSecret: "s",
    receiveId: "ou",
    receiveIdType: "open_id",
  });
  assert.equal(normalizeConfig({ groupId: "oc_1" }).receiveIdType, "chat_id");
});

test("parseCardActionEvent handles wrapped event and JSON value", () => {
  const event = parseCardActionEvent({
    event: {
      action: { value: JSON.stringify({ request_id: "r1", action: "deny" }) },
      operator: { operator_id: { open_id: "ou_1" } },
    },
  }, { receiveTime: 123 });
  assert.equal(event.eventType, EVENT_TYPES.BUTTON_ACTION);
  assert.equal(event.requestId, "r1");
  assert.equal(event.action, "deny");
  assert.equal(event.operatorId, "ou_1");
  assert.equal(event.receiveTime, 123);
});

test("parseCardActionEvent handles unwrapped event and object value", () => {
  const event = parseCardActionEvent({
    action: { value: { requestId: "r2", action: "allow" } },
    operator: { open_id: "ou_2" },
  });
  assert.equal(event.requestId, "r2");
  assert.equal(event.action, "allow");
  assert.equal(event.operatorId, "ou_2");
});

test("parseMessageReceiveEvent normalizes Feishu text messages", () => {
  const event = parseMessageReceiveEvent({
    event: {
      message: {
        content: JSON.stringify({ text: "status" }),
        chat_id: "oc_1",
        sender: { sender_id: { open_id: "ou_3" } },
      },
    },
  });
  assert.equal(event.eventType, EVENT_TYPES.TEXT_MESSAGE);
  assert.equal(event.text, "status");
  assert.equal(event.operatorId, "ou_3");
  assert.equal(event.chatId, "oc_1");
});

test("FeishuAdapter creates SDK clients and dispatcher on start", async () => {
  const registered = {};
  const fakeLark = {
    AppType: { SelfBuild: "self" },
    Domain: { Feishu: "feishu" },
    Client: class {
      constructor(config) { this.config = config; this.im = { message: { create: async () => ({ data: { message_id: "m1" } }), update: async () => ({ data: {} }) } }; }
    },
    WSClient: class {
      constructor(config) { this.config = config; }
      start({ eventDispatcher }) { this.eventDispatcher = eventDispatcher; }
    },
    EventDispatcher: class {
      register(map) { Object.assign(registered, map); }
    },
  };
  const adapter = new FeishuAdapter({ lark: fakeLark });
  await adapter.start({ appId: "cli", appSecret: "secret", openId: "ou" });
  assert.equal(typeof registered["card.action.trigger"], "function");
  assert.equal(typeof registered["im.message.receive_v1"], "function");
  const result = await adapter.sendApprovalCard({ requestId: "r1" });
  assert.equal(result.ok, true);
  assert.equal(result.messageId, "m1");
});

test("FeishuAdapter updates interactive cards through cardkit", async () => {
  const calls = [];
  const fakeLark = {
    AppType: { SelfBuild: "self" },
    Domain: { Feishu: "feishu" },
    Client: class {
      constructor() {
        this.im = { message: {
          create: async () => ({ data: { message_id: "m1" } }),
          patch: async (payload) => { calls.push({ method: "patch", payload }); return { data: { message_id: "m1" } }; },
          update: async (payload) => { calls.push({ method: "update", payload }); return { data: { message_id: "m1" } }; },
        } };
        this.cardkit = { v1: { card: {
          idConvert: async (payload) => { calls.push({ method: "idConvert", payload }); return { data: { card_id: "card1" } }; },
          update: async (payload) => { calls.push({ method: "cardUpdate", payload }); return { data: {} }; },
        } } };
      }
    },
    WSClient: class { start() {} },
    EventDispatcher: class { register() {} },
  };
  const adapter = new FeishuAdapter({ lark: fakeLark });
  await adapter.start({ appId: "cli", appSecret: "secret", openId: "ou" });

  const result = await adapter.updateMessage({ messageId: "m1", requestId: "r1", action: "allow" });

  assert.equal(result.ok, true);
  assert.equal(calls[0].method, "idConvert");
  assert.equal(calls[0].payload.data.message_id, "m1");
  assert.equal(calls[1].method, "cardUpdate");
  assert.equal(calls[1].payload.path.card_id, "card1");
  assert.match(calls[1].payload.data.card.data, /已批准/);
});

test("FeishuAdapter testConnection sends a real text message", async () => {
  const calls = [];
  const fakeLark = {
    AppType: { SelfBuild: "self" },
    Domain: { Feishu: "feishu" },
    Client: class {
      constructor() {
        this.im = { message: { create: async (payload) => {
          calls.push(payload);
          return { data: { message_id: "test-message" } };
        } } };
      }
    },
    WSClient: class { start() {} },
    EventDispatcher: class { register() {} },
  };
  const adapter = new FeishuAdapter({ lark: fakeLark });
  await adapter.start({ appId: "cli", appSecret: "secret", openId: "ou_test" });

  const result = await adapter.testConnection();

  assert.equal(result.ok, true);
  assert.equal(result.messageId, "test-message");
  assert.equal(result.message, "飞书测试消息已发送");
  assert.equal(calls[0].params.receive_id_type, "open_id");
  assert.equal(calls[0].data.receive_id, "ou_test");
  assert.equal(calls[0].data.msg_type, "text");
  assert.match(JSON.parse(calls[0].data.content).text, /Clawd/);
});
