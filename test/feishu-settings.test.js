"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  cloneDefaultFeishuSettings,
  normalizeFeishuSettings,
  validateFeishuSettings,
} = require("../src/feishu-settings");

test("normalizeFeishuSettings preserves plaintext App Secret", () => {
  const normalized = normalizeFeishuSettings({
    enabled: true,
    appId: " cli ",
    appSecret: " secret ",
    openId: " ou_1 ",
  });

  assert.equal(normalized.appId, "cli");
  assert.equal(normalized.appSecret, "secret");
});

test("normalizeFeishuSettings adds configured OpenID to whitelist", () => {
  const normalized = normalizeFeishuSettings({
    openId: " ou_owner ",
    whiteList: ["ou_other", "ou_owner"],
  });

  assert.deepEqual(normalized.whiteList, ["ou_other", "ou_owner"]);

  const missing = normalizeFeishuSettings({
    openId: " ou_owner ",
    whiteList: ["ou_other"],
  });

  assert.deepEqual(missing.whiteList, ["ou_owner", "ou_other"]);
});

test("validateFeishuSettings accepts plaintext App Secret and rejects unknown fields", () => {
  assert.deepEqual(validateFeishuSettings({ appSecret: "secret" }), { status: "ok" });
  assert.equal(validateFeishuSettings({ appSecretPlain: "secret" }).status, "error");
});

test("cloneDefaultFeishuSettings includes plaintext App Secret field", () => {
  const defaults = cloneDefaultFeishuSettings();
  assert.equal(defaults.appSecret, "");
  assert.equal(defaults.brokerHeartbeatEnabled, false);
});
