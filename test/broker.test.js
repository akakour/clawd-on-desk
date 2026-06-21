"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");

const { createBrokerApiServer, LocalBrokerClient, LocalBrokerService } = require("../src/services/broker");
const { shouldRunAsNode } = require("../src/services/broker/supervisor");
const { acquireFileLock, ensureAccessToken } = require("../src/services/broker/singleton");
const { getRuntimePaths, writeJsonFile } = require("../src/services/broker/runtime-paths");

function tempPaths() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "clawd-broker-test-"));
  return getRuntimePaths({ baseDir });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function post(port, pathname, body, token) {
  const payload = JSON.stringify(body || {});
  return new Promise((resolve, reject) => {
    const req = http.request({
      method: "POST",
      hostname: "127.0.0.1",
      port,
      path: pathname,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(payload),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ statusCode: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") }));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

test("broker supervisor runs Electron executable as Node", () => {
  assert.equal(shouldRunAsNode("/Applications/Electron.app/Contents/MacOS/Electron"), true);
  assert.equal(shouldRunAsNode("C:\\tools\\electron.exe"), true);
  assert.equal(shouldRunAsNode(process.execPath), Boolean(process.versions && process.versions.electron));
});

test("broker file lock allows one owner and rejects another", () => {
  const paths = tempPaths();
  const first = acquireFileLock(paths);
  assert.equal(first.acquired, true);
  const second = acquireFileLock(paths);
  assert.equal(second.acquired, false);
  first.release();
});

test("broker API rejects unauthenticated local mutation requests", async () => {
  const service = new LocalBrokerService();
  const server = createBrokerApiServer({ service, token: "secret" });
  const port = await listen(server);
  try {
    const response = await post(port, "/configure", { config: {} }, "");
    assert.equal(response.statusCode, 401);
  } finally {
    await close(server);
  }
});

test("broker client configures service through runtime endpoint and token", async () => {
  const paths = tempPaths();
  const token = ensureAccessToken(paths);
  const service = new LocalBrokerService();
  const server = createBrokerApiServer({ service, token });
  const port = await listen(server);
  writeJsonFile(paths.infoFile, { endpoint: `http://127.0.0.1:${port}`, pid: process.pid, port });
  try {
    const client = new LocalBrokerClient({ paths });
    const response = await client.configure({ enabled: false });
    assert.equal(response.ok, true);
    assert.equal(response.status.connectionState, "disabled");
  } finally {
    await close(server);
  }
});

test("broker configure starts Feishu adapter when config is complete", async () => {
  let startCount = 0;
  class FakeAdapter {
    constructor() {
      this.platform = "feishu";
      this.capabilities = { supportsInteractiveCard: true, supportsCardCallback: true, supportsCardUpdate: true, supportsTextCommand: true };
    }
    async start() { startCount += 1; }
    async stop() {}
    onEvent() {}
    async sendApprovalCard() { return { ok: true }; }
    async sendMessage() { return { ok: true }; }
    async updateMessage() { return { ok: true }; }
    async testConnection() { return { ok: true }; }
  }
  const service = new LocalBrokerService({ FeishuAdapter: FakeAdapter });
  const status = await service.configure({
    enabled: true,
    approvalEnabled: true,
    appId: "cli",
    appSecret: "secret",
    receiveId: "ou",
  });
  assert.equal(startCount, 1);
  assert.equal(status.started, true);
  assert.equal(status.connectionState, "online");
  await service.stop();
});

test("broker sends lifecycle notifications on stop and restart", async () => {
  const messages = [];
  class FakeAdapter {
    constructor() {
      this.platform = "feishu";
      this.capabilities = { supportsInteractiveCard: true, supportsCardCallback: true, supportsCardUpdate: true, supportsTextCommand: true };
    }
    async start() {}
    async stop() {}
    onEvent() {}
    async sendApprovalCard() { return { ok: true }; }
    async sendMessage(message) { messages.push(message); return { ok: true }; }
    async updateMessage() { return { ok: true }; }
    async testConnection() { return { ok: true }; }
  }
  const service = new LocalBrokerService({ FeishuAdapter: FakeAdapter });
  await service.configure({ enabled: true, approvalEnabled: true, appId: "cli", appSecret: "secret", receiveId: "ou" });
  await service.stop();
  assert.equal(messages.some((message) => /正在停止/.test(message.summary)), true);

  messages.length = 0;
  await service.configure({ enabled: true, approvalEnabled: true, appId: "cli", appSecret: "secret", receiveId: "ou" });
  await service.configure({ enabled: true, approvalEnabled: true, appId: "cli2", appSecret: "secret", receiveId: "ou" });
  assert.equal(messages.some((message) => /正在重启/.test(message.summary)), true);
  assert.equal(messages.some((message) => /已重启/.test(message.summary)), true);
  await service.stop({ notify: false });
});

test("broker heartbeat sends status when enabled", async () => {
  const messages = [];
  let scheduled = null;
  class FakeAdapter {
    constructor() {
      this.platform = "feishu";
      this.capabilities = { supportsInteractiveCard: true, supportsCardCallback: true, supportsCardUpdate: true, supportsTextCommand: true };
    }
    async start() {}
    async stop() {}
    onEvent() {}
    async sendApprovalCard() { return { ok: true }; }
    async sendMessage(message) { messages.push(message); return { ok: true }; }
    async updateMessage() { return { ok: true }; }
    async testConnection() { return { ok: true }; }
  }
  const service = new LocalBrokerService({
    FeishuAdapter: FakeAdapter,
    heartbeatIntervalMs: 123,
    setInterval(fn, delay) { scheduled = { fn, delay }; return 1; },
    clearInterval() { scheduled = null; },
  });
  await service.configure({ enabled: true, approvalEnabled: true, brokerHeartbeatEnabled: true, appId: "cli", appSecret: "secret", receiveId: "ou" });
  assert.equal(scheduled.delay, 123);
  await scheduled.fn();
  assert.equal(messages.some((message) => /正常运行/.test(message.summary)), true);
  await service.configure({ enabled: true, approvalEnabled: true, brokerHeartbeatEnabled: false, appId: "cli", appSecret: "secret", receiveId: "ou" });
  assert.equal(scheduled, null);
  await service.stop({ notify: false });
});

test("broker local approval resolution updates remote card", async () => {
  const adapters = [];
  class FakeAdapter {
    constructor() {
      this.platform = "feishu";
      this.capabilities = { supportsInteractiveCard: true, supportsCardCallback: true, supportsCardUpdate: true, supportsTextCommand: true };
      this.handlers = [];
      adapters.push(this);
    }
    async start() {}
    async stop() {}
    onEvent(handler) { this.handlers.push(handler); }
    async sendApprovalCard(card) { this.card = card; return { ok: true, messageId: "m-local" }; }
    async sendMessage() { return { ok: true }; }
    async updateMessage(update) { this.updated = update; return { ok: true }; }
    async testConnection() { return { ok: true }; }
  }
  const service = new LocalBrokerService({ FeishuAdapter: FakeAdapter, config: {
    enabled: true,
    approvalEnabled: true,
    appId: "cli",
    appSecret: "secret",
    receiveId: "ou",
  } });
  const pending = service.requestApproval({ requestId: "r-local", toolName: "Bash" });
  await new Promise((resolve) => setImmediate(resolve));
  const result = await service.resolveLocalApproval({ requestId: "r-local", action: "deny", operatorName: "本地审批" });
  assert.equal(result.ok, true);
  assert.equal(await pending, "deny");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(adapters[0].updated.messageId, "m-local");
  assert.equal(adapters[0].updated.action, "deny");
  await service.stop({ notify: false });
});

test("broker API serializes send errors", async () => {
  const service = {
    getStatus: () => ({ ok: true }),
    async sendNotification() {
      const error = new Error("Feishu rejected interactive card");
      error.code = 99991663;
      error.data = { msg: "bad card" };
      return { ok: false, platform: "feishu", error };
    },
  };
  const server = createBrokerApiServer({ service, token: "secret" });
  const port = await listen(server);
  try {
    const response = await post(port, "/notification/send", { message: { type: "status" } }, "secret");
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.ok, false);
    assert.equal(response.body.result.error.message, "Feishu rejected interactive card");
    assert.equal(response.body.result.error.code, 99991663);
    assert.deepEqual(response.body.result.error.data, { msg: "bad card" });
  } finally {
    await close(server);
  }
});

test("broker service routes approval through one adapter instance", async () => {
  const adapters = [];
  class FakeAdapter {
    constructor() {
      this.platform = "feishu";
      this.capabilities = { supportsInteractiveCard: true, supportsCardCallback: true, supportsCardUpdate: true, supportsTextCommand: true };
      this.handlers = [];
      adapters.push(this);
    }
    async start() {}
    async stop() {}
    onEvent(handler) { this.handlers.push(handler); }
    async sendApprovalCard(card) { this.card = card; return { ok: true, messageId: "m1" }; }
    async sendMessage() { return { ok: true }; }
    async updateMessage(update) { this.updated = update; return { ok: true }; }
    async testConnection() { return { ok: true }; }
    emit(event) { this.handlers.forEach((handler) => handler(event)); }
  }
  const service = new LocalBrokerService({ FeishuAdapter: FakeAdapter, config: {
    enabled: true,
    approvalEnabled: true,
    appId: "cli",
    appSecret: "secret",
    receiveId: "ou",
    whiteList: ["ou_user"],
  } });
  const promise = service.requestApproval({ requestId: "r1", toolName: "Bash" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(adapters.length, 1);
  adapters[0].emit({ eventType: "button_action", platform: "feishu", requestId: "r1", action: "allow", operatorId: "ou_user" });
  assert.equal(await promise, "allow");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(adapters[0].updated.messageId, "m1");
  assert.equal(adapters[0].updated.action, "allow");
  await service.start();
  assert.equal(adapters.length, 1);
  await service.stop();
});
