"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { renderApprovalCard, renderApprovalResultCard } = require("../src/services/messaging/adapters/feishu/card-renderer");
const { ApprovalCardDispatcher, buildBatchCard, shouldBatchRead } = require("../src/services/messaging/approval-card-dispatcher");

test("renderApprovalCard includes request action values", () => {
  const card = renderApprovalCard({ requestId: "r1", operationType: "shell", command: "npm test", riskLevel: "high" });
  const actions = card.elements.find((element) => element.tag === "action").actions;
  assert.deepEqual(actions.map((action) => action.value), [
    { requestId: "r1", action: "allow" },
    { requestId: "r1", action: "deny" },
  ]);
  assert.equal(card.header.template, "red");
});

test("renderApprovalCard renders batch read cards with independent buttons", () => {
  const card = renderApprovalCard({ items: [{ requestId: "r1", filePath: "a.js" }, { requestId: "r2", filePath: "b.js" }] });
  const actionBlocks = card.elements.filter((element) => element.tag === "action");
  assert.equal(actionBlocks.length, 2);
  assert.equal(actionBlocks[1].actions[0].value.requestId, "r2");
});

test("renderApprovalResultCard renders processed status", () => {
  const card = renderApprovalResultCard({ requestId: "r1", action: "deny", operatorId: "ou" });
  assert.equal(card.header.template, "red");
  assert.match(card.elements[0].text.content, /ou/);
});

test("ApprovalCardDispatcher batches read requests by project", async () => {
  let timer = null;
  let sent = null;
  const dispatcher = new ApprovalCardDispatcher({
    messaging: { sendApprovalCard: async (platform, card) => { sent = { platform, card }; return { ok: true, card }; } },
    setTimeout(fn) { timer = fn; return 1; },
  });
  const p1 = dispatcher.dispatch({ requestId: "r1", operationType: "read", pushReadOnly: true, projectPath: "/p", filePath: "a" });
  const p2 = dispatcher.dispatch({ requestId: "r2", operationType: "read", pushReadOnly: true, projectPath: "/p", filePath: "b" });
  timer();
  const results = await Promise.all([p1, p2]);
  assert.equal(results[0].ok, true);
  assert.equal(sent.platform, "feishu");
  assert.equal(sent.card.items.length, 2);
});

test("ApprovalCardDispatcher sends high risk requests independently", async () => {
  assert.equal(shouldBatchRead({ operationType: "shell", pushReadOnly: true }), false);
  assert.equal(buildBatchCard([{ requestId: "r1" }]).requestId, "r1");
});
