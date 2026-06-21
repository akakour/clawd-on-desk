"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { RemoteCommandHandler, parseCommand } = require("../src/services/messaging/remote-command-handler");
const { EVENT_TYPES } = require("../src/services/messaging");

function textEvent(text, operatorId = "ou_1") {
  return { eventType: EVENT_TYPES.TEXT_MESSAGE, platform: "feishu", text, operatorId };
}

function createMessaging() {
  const sent = [];
  return {
    sent,
    sendMessage: async (platform, message) => {
      sent.push({ platform, message });
      return { ok: true, message };
    },
  };
}

test("parseCommand parses command and args", () => {
  assert.deepEqual(parseCommand("status now"), { name: "status", args: ["now"], raw: "status now" });
});

test("RemoteCommandHandler rejects non-whitelisted users", async () => {
  const messaging = createMessaging();
  const handler = new RemoteCommandHandler({ messaging, isAllowedOperator: () => false });
  await handler.handleEvent(textEvent("status", "bad"));
  assert.match(messaging.sent[0].message.text, /无权限/);
});

test("RemoteCommandHandler executes status and log commands", async () => {
  const messaging = createMessaging();
  const handler = new RemoteCommandHandler({
    messaging,
    isAllowedOperator: () => true,
    actions: {
      status: async () => ({ ok: true, text: "running" }),
      log: async () => ({ ok: true, text: "last logs" }),
    },
  });
  await handler.handleEvent(textEvent("status"));
  await handler.handleEvent(textEvent("log"));
  assert.equal(messaging.sent[0].message.text, "running");
  assert.equal(messaging.sent[1].message.text, "last logs");
});

test("RemoteCommandHandler blocks high risk commands when disabled", async () => {
  const messaging = createMessaging();
  const handler = new RemoteCommandHandler({ messaging, isAllowedOperator: () => true, highRiskEnabled: () => false });
  await handler.handleEvent(textEvent("stop"));
  assert.match(messaging.sent[0].message.text, /禁用/);
});

test("RemoteCommandHandler requires confirmation for high risk commands", async () => {
  const messaging = createMessaging();
  let timer = null;
  let stopped = false;
  const handler = new RemoteCommandHandler({
    messaging,
    isAllowedOperator: () => true,
    highRiskEnabled: () => true,
    setTimeout(fn) { timer = fn; return 1; },
    clearTimeout() {},
    now: () => 100,
    actions: { stop: async () => { stopped = true; return { ok: true, text: "stopped" }; } },
  });
  await handler.handleEvent(textEvent("stop"));
  const match = messaging.sent[0].message.text.match(/确认ID：(.+)$/);
  assert.ok(match);
  await handler.confirm(match[1], "ou_1");
  assert.equal(stopped, true);
  assert.equal(messaging.sent[1].message.text, "stopped");
  assert.equal(typeof timer, "function");
});

test("RemoteCommandHandler expires high risk confirmations", async () => {
  const messaging = createMessaging();
  let timer = null;
  const handler = new RemoteCommandHandler({ messaging, isAllowedOperator: () => true, highRiskEnabled: () => true, setTimeout(fn) { timer = fn; return 1; } });
  await handler.handleEvent(textEvent("denyall"));
  const id = messaging.sent[0].message.text.match(/确认ID：(.+)$/)[1];
  timer();
  const result = await handler.confirm(id, "ou_1");
  assert.equal(result.ok, false);
});
