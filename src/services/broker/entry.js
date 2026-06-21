#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { getRuntimePaths, ensureRuntimeDir } = require("./runtime-paths");
const {
  acquireFileLock,
  buildRuntimeInfo,
  clearRuntimeInfo,
  ensureAccessToken,
  resolvePort,
  writeRuntimeInfo,
} = require("./singleton");
const { createBrokerApiServer } = require("./api");
const { LocalBrokerService } = require("./service");

function readPackageVersion() {
  try {
    const pkg = require(path.join(__dirname, "..", "..", "..", "package.json"));
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

async function main(options = {}) {
  const paths = getRuntimePaths(options);
  ensureRuntimeDir(paths);
  const lock = acquireFileLock(paths);
  if (!lock.acquired) {
    console.error(`Clawd Broker: another broker appears to be running (${lock.reason || "locked"})`);
    process.exitCode = 2;
    return null;
  }

  const token = ensureAccessToken(paths);
  const service = new LocalBrokerService({ config: options.config || {} });
  service.on("log", (entry = {}) => appendLog(paths.logFile, entry.message || "service log", entry.detail || entry));
  service.on("status", (status = {}) => appendLog(paths.logFile, "service status", status));
  service.on("approval-resolved", ({ task, event } = {}) => appendLog(paths.logFile, "approval resolved", {
    requestId: task && task.requestId,
    messageId: task && task.feishuMessageId,
    action: event && event.action,
    operatorId: event && event.operatorId,
    status: task && task.status,
  }));
  const server = createBrokerApiServer({
    service,
    token,
    logger: (message, detail) => appendLog(paths.logFile, message, detail),
  });
  const port = resolvePort(options);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const info = buildRuntimeInfo(paths, server, { version: readPackageVersion(), port });
  writeRuntimeInfo(paths, info);
  appendLog(paths.logFile, "broker started", info.endpoint);

  const cleanup = () => {
    try { service.stop(); } catch {}
    try { server.close(); } catch {}
    try { clearRuntimeInfo(paths); } catch {}
    try { lock.release(); } catch {}
  };
  process.once("SIGINT", () => { cleanup(); process.exit(0); });
  process.once("SIGTERM", () => { cleanup(); process.exit(0); });
  process.once("exit", cleanup);
  return { server, service, paths, info, cleanup };
}

function appendLog(filePath, message, detail) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const entry = {
      timestamp: new Date().toISOString(),
      pid: process.pid,
      message,
      ...(detail === undefined || detail === null || detail === "" ? {} : { detail: normalizeLogDetail(detail) }),
    };
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`);
  } catch {}
}

function normalizeLogDetail(detail) {
  if (detail instanceof Error) return serializeError(detail);
  if (typeof detail === "string") return detail;
  return JSON.parse(JSON.stringify(detail, (_key, value) => {
    if (value instanceof Error) return serializeError(value);
    return value;
  }));
}

function serializeError(error) {
  const out = {
    name: error.name || "Error",
    message: error.message || String(error),
  };
  for (const key of ["code", "status", "statusCode"]) {
    if (error[key] !== undefined) out[key] = error[key];
  }
  if (error.data !== undefined) out.data = error.data;
  if (error.response && error.response.data !== undefined) out.responseData = error.response.data;
  if (error.response && error.response.status !== undefined) out.responseStatus = error.response.status;
  return out;
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Clawd Broker: failed to start:", err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  main,
};
