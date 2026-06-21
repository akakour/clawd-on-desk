"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { FeishuConnectionManager } = require("../src/services/messaging/adapters/feishu/connection-manager");
const { CONNECTION_STATES } = require("../src/services/messaging");

function createClient() {
  const statusHandlers = [];
  const eventHandlers = [];
  return {
    startCalls: 0,
    stopCalls: 0,
    failStart: false,
    onStatus(handler) { statusHandlers.push(handler); },
    onEvent(handler) { eventHandlers.push(handler); },
    async start() {
      this.startCalls += 1;
      if (this.failStart) throw new Error("boom");
      statusHandlers.forEach((handler) => handler({ status: CONNECTION_STATES.ONLINE }));
    },
    async stop() { this.stopCalls += 1; },
    emitStatus(status) { statusHandlers.forEach((handler) => handler({ status })); },
    emitEvent(event) { eventHandlers.forEach((handler) => handler(event)); },
  };
}

test("FeishuConnectionManager tracks online and disconnected states", async () => {
  const client = createClient();
  const manager = new FeishuConnectionManager({ client });
  const statuses = [];
  manager.onStatus((status) => statuses.push(status.status));

  await manager.start({ appId: "cli", appSecret: "secret" });
  assert.equal(manager.status, CONNECTION_STATES.ONLINE);
  await manager.stop();
  assert.equal(manager.status, CONNECTION_STATES.DISCONNECTED);
  assert.equal(client.stopCalls, 1);
  assert.ok(statuses.includes(CONNECTION_STATES.CONNECTING));
  assert.ok(statuses.includes(CONNECTION_STATES.ONLINE));
});

test("FeishuConnectionManager schedules reconnect with configured delay", async () => {
  const client = createClient();
  let scheduled = null;
  const manager = new FeishuConnectionManager({
    client,
    reconnectDelaysMs: [5],
    setTimeout(fn, delay) { scheduled = { fn, delay }; return 1; },
    clearTimeout() {},
  });
  await manager.start({ appId: "cli", appSecret: "secret" });
  client.emitStatus(CONNECTION_STATES.DISCONNECTED);
  assert.equal(scheduled.delay, 5);
  assert.equal(client.startCalls, 1);
  scheduled.fn();
  assert.equal(client.startCalls, 2);
});

test("FeishuConnectionManager forwards adapter events", async () => {
  const client = createClient();
  const manager = new FeishuConnectionManager({ client });
  let seen = null;
  manager.onEvent((event) => { seen = event; });
  client.emitEvent({ requestId: "r1" });
  assert.equal(seen.requestId, "r1");
});
