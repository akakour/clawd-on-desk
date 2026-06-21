"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function encryptAppSecret(plainText, safeStorage) {
  const secret = String(plainText || "");
  if (!secret) return { status: "ok", encrypted: "" };
  if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== "function" || !safeStorage.isEncryptionAvailable()) {
    return { status: "manual", message: "safeStorage is not available" };
  }
  const encrypted = safeStorage.encryptString(secret);
  return { status: "ok", encrypted: Buffer.from(encrypted).toString("base64") };
}

function decryptAppSecret(encryptedBase64, safeStorage) {
  const value = String(encryptedBase64 || "");
  if (!value) return { status: "ok", secret: "" };
  if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== "function" || !safeStorage.isEncryptionAvailable()) {
    return { status: "manual", message: "safeStorage is not available" };
  }
  try {
    const buffer = Buffer.from(value, "base64");
    return { status: "ok", secret: safeStorage.decryptString(buffer) };
  } catch (error) {
    return { status: "error", message: error && error.message ? error.message : String(error) };
  }
}

function isAllowedOpenId(openId, whiteList) {
  const id = String(openId || "").trim();
  return !!id && Array.isArray(whiteList) && whiteList.includes(id);
}

function normalizeWhiteList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || "").trim()).filter(Boolean))];
}

class FeishuAuditLogger {
  constructor(options = {}) {
    this.fs = options.fs || fs;
    this.filePath = options.filePath || path.join(os.homedir(), ".clawd", "logs", "feishu-audit.log");
    this.now = options.now || (() => new Date().toISOString());
  }

  append(record = {}) {
    const entry = {
      timestamp: record.timestamp || this.now(),
      requestId: record.requestId || "",
      action: record.action || "",
      operator: record.operator || record.operatorId || "",
      operatorName: record.operatorName || "",
      result: record.result || "",
      detail: record.detail || "",
      source: record.source || "",
    };
    this.fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.fs.appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, "utf8");
    return entry;
  }
}

module.exports = {
  encryptAppSecret,
  decryptAppSecret,
  isAllowedOpenId,
  normalizeWhiteList,
  FeishuAuditLogger,
};
