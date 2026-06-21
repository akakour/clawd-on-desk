"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { ApprovalTaskManager, clampTimeout } = require("../src/services/messaging/approval-task-manager");

test("clampTimeout keeps approval timeout within 60-600 seconds", () => {
  assert.equal(clampTimeout(1, 300), 60);
  assert.equal(clampTimeout(999, 300), 600);
  assert.equal(clampTimeout(120, 300), 120);
});

test("ApprovalTaskManager adds and resolves allow tasks", () => {
  let timerFn = null;
  let resolved = null;
  const manager = new ApprovalTaskManager({ setTimeout(fn) { timerFn = fn; return 1; }, clearTimeout() {} });
  const task = manager.add({ requestId: "r1", resolver: (value) => { resolved = value; }, operationType: "shell", command: "npm test" });
  assert.equal(task.status, "pending");
  assert.equal(task.command, "npm test");
  assert.equal(manager.size(), 1);

  const result = manager.finish("r1", "allow", { source: "local" });
  assert.equal(result.ok, true);
  assert.equal(resolved.action, "allow");
  assert.equal(manager.size(), 0);
  assert.equal(typeof timerFn, "function");
});

test("ApprovalTaskManager times out tasks as deny", () => {
  let timerFn = null;
  let resolved = null;
  const manager = new ApprovalTaskManager({ setTimeout(fn) { timerFn = fn; return 1; }, clearTimeout() {} });
  manager.add({ requestId: "r1", resolver: (value) => { resolved = value; }, timeoutSeconds: 60 });
  timerFn();
  assert.equal(resolved.action, "deny");
  assert.equal(resolved.status, "timeout");
  assert.equal(manager.size(), 0);
});

test("ApprovalTaskManager rejects oldest task when capacity is full", () => {
  const resolved = [];
  const manager = new ApprovalTaskManager({ maxTasks: 1, setTimeout() { return 1; }, clearTimeout() {} });
  manager.add({ requestId: "old", resolver: (value) => resolved.push(["old", value]) });
  manager.add({ requestId: "new", resolver: (value) => resolved.push(["new", value]) });
  assert.equal(manager.size(), 1);
  assert.equal(manager.get("old"), null);
  assert.equal(manager.get("new").requestId, "new");
  assert.equal(resolved[0][0], "old");
  assert.equal(resolved[0][1].action, "deny");
});

test("ApprovalTaskManager only accepts first completion", () => {
  let count = 0;
  const manager = new ApprovalTaskManager({ setTimeout() { return 1; }, clearTimeout() {} });
  manager.add({ requestId: "r1", resolver: () => { count += 1; } });
  assert.equal(manager.finish("r1", "deny").ok, true);
  assert.equal(manager.finish("r1", "allow").ok, false);
  assert.equal(count, 1);
});
