"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { FeishuApprovalClient, normalizeConfig, buildApprovalCardPayload } = require("../src/feishu-approval-client");

function createBrokerClient(decision = "allow") {
  return {
    configured: null,
    requests: [],
    async configure(config) { this.configured = config; return { ok: true }; },
    async requestApproval(payload) { this.requests.push(payload); return decision; },
  };
}

test("normalizeConfig chooses receive id and preserves broker flags", () => {
  const config = normalizeConfig({
    enabled: true,
    approvalEnabled: true,
    notificationsEnabled: true,
    remoteCommandEnabled: true,
    brokerHeartbeatEnabled: true,
    openId: "ou",
    whiteList: ["ou"],
  });
  assert.equal(config.receiveId, "ou");
  assert.equal(config.approvalEnabled, true);
  assert.equal(config.notificationsEnabled, true);
  assert.equal(config.remoteCommandEnabled, true);
  assert.equal(config.brokerHeartbeatEnabled, true);
  assert.deepEqual(config.whiteList, ["ou"]);
  assert.equal(normalizeConfig({ enabled: true, receiveType: "group", groupId: "oc" }).receiveIdType, "chat_id");
});

test("buildApprovalCardPayload maps permission payload", () => {
  const card = buildApprovalCardPayload({ toolName: "Bash", command: "npm test" }, { receiveId: "ou", receiveIdType: "open_id" }, "r1");
  assert.equal(card.requestId, "r1");
  assert.equal(card.command, "npm test");
  assert.equal(card.receiveId, "ou");
});

test("FeishuApprovalClient routes approval through broker client", async () => {
  const brokerClient = createBrokerClient("allow");
  const client = new FeishuApprovalClient({ enabled: true, approvalEnabled: true, notificationsEnabled: true, remoteCommandEnabled: true, appId: "cli", appSecret: "secret", receiveId: "ou", timeoutSeconds: 240 }, { client: brokerClient });
  assert.equal(await client.requestApproval({ requestId: "r1", toolName: "Bash" }), "allow");
  assert.equal(brokerClient.configured.appId, "cli");
  assert.equal(brokerClient.configured.approvalEnabled, true);
  assert.equal(brokerClient.configured.notificationsEnabled, true);
  assert.equal(brokerClient.configured.remoteCommandEnabled, true);
  assert.equal(brokerClient.requests[0].requestId, "r1");
  assert.equal(brokerClient.requests[0].timeoutSeconds, 240);
});

test("FeishuApprovalClient returns null when disabled", async () => {
  const client = new FeishuApprovalClient({ enabled: false }, { client: createBrokerClient() });
  assert.equal(await client.requestApproval({ requestId: "r1" }), null);
});
