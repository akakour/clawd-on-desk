"use strict";

const fs = require("fs");
const crypto = require("crypto");
const { DEFAULT_BROKER_PORT, ensureRuntimeDir, readJsonFile, writeJsonFile } = require("./runtime-paths");

function readAccessToken(paths) {
  try {
    const token = fs.readFileSync(paths.tokenFile, "utf8").trim();
    return token || null;
  } catch {
    return null;
  }
}

function ensureAccessToken(paths) {
  ensureRuntimeDir(paths);
  const existing = readAccessToken(paths);
  if (existing) return existing;
  const token = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(paths.tokenFile, `${token}\n`, { mode: 0o600, flag: "wx" });
  try { fs.chmodSync(paths.tokenFile, 0o600); } catch {}
  return token;
}

function resolvePort(options = {}) {
  const value = options.port || process.env.CLAWD_BROKER_PORT;
  const number = Number(value);
  if (Number.isInteger(number) && number > 0 && number < 65536) return number;
  return DEFAULT_BROKER_PORT;
}

function readRuntimeInfo(paths) {
  return readJsonFile(paths.infoFile);
}

function writeRuntimeInfo(paths, info) {
  ensureRuntimeDir(paths);
  writeJsonFile(paths.infoFile, info);
  return info;
}

function clearRuntimeInfo(paths) {
  for (const filePath of [paths.infoFile, paths.lockFile]) {
    try { fs.unlinkSync(filePath); } catch {}
  }
}

function isProcessAlive(pid) {
  const number = Number(pid);
  if (!Number.isInteger(number) || number <= 0) return false;
  try {
    process.kill(number, 0);
    return true;
  } catch (err) {
    return err && err.code === "EPERM";
  }
}

function acquireFileLock(paths, options = {}) {
  ensureRuntimeDir(paths);
  try {
    const fd = fs.openSync(paths.lockFile, "wx", 0o600);
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
    return {
      acquired: true,
      release() {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(paths.lockFile); } catch {}
      },
    };
  } catch (err) {
    const info = readJsonFile(paths.lockFile);
    if (info && !isProcessAlive(info.pid)) {
      try { fs.unlinkSync(paths.lockFile); } catch {}
      if (options.retry !== false) return acquireFileLock(paths, { ...options, retry: false });
    }
    return { acquired: false, reason: err && err.code === "EEXIST" ? "locked" : "lock-error", error: err };
  }
}

function buildRuntimeInfo(paths, server, options = {}) {
  const address = server && typeof server.address === "function" ? server.address() : null;
  const port = address && typeof address === "object" ? address.port : resolvePort(options);
  return {
    pid: process.pid,
    version: options.version || "0.0.0",
    endpoint: `http://127.0.0.1:${port}`,
    host: "127.0.0.1",
    port,
    startedAt: new Date().toISOString(),
    tokenFile: paths.tokenFile,
  };
}

module.exports = {
  acquireFileLock,
  buildRuntimeInfo,
  clearRuntimeInfo,
  ensureAccessToken,
  isProcessAlive,
  readAccessToken,
  readRuntimeInfo,
  resolvePort,
  writeRuntimeInfo,
};
