"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  encryptAppSecret,
  decryptAppSecret,
  isAllowedOpenId,
  normalizeWhiteList,
  FeishuAuditLogger,
} = require("../src/feishu-security");

function fakeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (text) => Buffer.from(`enc:${text}`),
    decryptString: (buffer) => Buffer.from(buffer).toString().replace(/^enc:/, ""),
  };
}

test("encryptAppSecret and decryptAppSecret use safeStorage base64", () => {
  const encrypted = encryptAppSecret("secret", fakeSafeStorage());
  assert.equal(encrypted.status, "ok");
  assert.notEqual(encrypted.encrypted, "secret");
  const decrypted = decryptAppSecret(encrypted.encrypted, fakeSafeStorage());
  assert.equal(decrypted.secret, "secret");
});

test("safeStorage unavailable switches to manual mode", () => {
  assert.equal(encryptAppSecret("secret", fakeSafeStorage(false)).status, "manual");
  assert.equal(decryptAppSecret("abc", fakeSafeStorage(false)).status, "manual");
});

test("OpenID whitelist normalizes and checks values", () => {
  const whiteList = normalizeWhiteList([" ou_1 ", "", "ou_1", "ou_2"]);
  assert.deepEqual(whiteList, ["ou_1", "ou_2"]);
  assert.equal(isAllowedOpenId("ou_1", whiteList), true);
  assert.equal(isAllowedOpenId("ou_bad", whiteList), false);
});

test("FeishuAuditLogger appends JSON lines", () => {
  const writes = [];
  const dirs = [];
  const logger = new FeishuAuditLogger({
    filePath: "/tmp/feishu-audit.log",
    now: () => "2026-06-21T00:00:00.000Z",
    fs: {
      mkdirSync: (dir) => dirs.push(dir),
      appendFileSync: (file, text) => writes.push({ file, text }),
    },
  });
  const entry = logger.append({ requestId: "r1", action: "approve", operator: "ou", result: "success", source: "feishu" });
  assert.equal(entry.timestamp, "2026-06-21T00:00:00.000Z");
  assert.equal(dirs.length, 1);
  assert.match(writes[0].text, /"requestId":"r1"/);
});
