"use strict";

const http = require("http");
const { URL } = require("url");

const MAX_BODY_BYTES = 1024 * 1024;

function createBrokerApiServer(options = {}) {
  const service = requireOption(options.service, "service");
  const token = String(requireOption(options.token, "token"));
  const logger = options.logger || (() => {});

  return http.createServer((req, res) => {
    handleRequest(req, res, { service, token, logger }).catch((err) => {
      logger("request failed", err);
      sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err || "unknown error") });
    });
  });
}

async function handleRequest(req, res, context) {
  if (!isLocalRequest(req)) return sendJson(res, 403, { ok: false, error: "local requests only" });
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/health") {
    return sendJson(res, 200, { ok: true, status: context.service.getStatus() });
  }
  if (!isAuthorized(req, context.token)) return sendJson(res, 401, { ok: false, error: "unauthorized" });

  if (req.method === "GET" && url.pathname === "/status") {
    return sendJson(res, 200, { ok: true, status: context.service.getStatus() });
  }
  if (req.method === "POST" && url.pathname === "/configure") {
    const body = await readJsonBody(req);
    const status = await context.service.configure(body.config || body);
    return sendJson(res, 200, { ok: true, status });
  }
  if (req.method === "POST" && url.pathname === "/approval/request") {
    const body = await readJsonBody(req);
    const decision = await context.service.requestApproval(body.payload || body);
    return sendJson(res, 200, { ok: true, decision });
  }
  if (req.method === "POST" && url.pathname === "/approval/local-resolved") {
    const body = await readJsonBody(req);
    const result = await context.service.resolveLocalApproval(body.payload || body);
    return sendJson(res, 200, { ok: result && result.ok !== false, result });
  }
  if (req.method === "POST" && url.pathname === "/notification/send") {
    const body = await readJsonBody(req);
    const result = await context.service.sendNotification(body.message || body);
    return sendJson(res, 200, { ok: result && result.ok !== false, result });
  }
  if (req.method === "POST" && url.pathname === "/feishu/test-connection") {
    const result = await context.service.testConnection();
    return sendJson(res, 200, { ok: result && result.ok !== false, result });
  }
  if (req.method === "POST" && url.pathname === "/feishu/open-id") {
    const result = await context.service.getMyOpenId();
    return sendJson(res, 200, { ok: result && result.ok !== false, result });
  }
  if (req.method === "POST" && url.pathname === "/shutdown") {
    await context.service.stop();
    sendJson(res, 200, { ok: true });
    setTimeout(() => process.kill(process.pid, "SIGTERM"), 10);
    return;
  }
  return sendJson(res, 404, { ok: false, error: "not found" });
}

function isLocalRequest(req) {
  const address = req.socket && req.socket.remoteAddress;
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function isAuthorized(req, token) {
  const header = req.headers.authorization || "";
  return header === `Bearer ${token}` || req.headers["x-clawd-broker-token"] === token;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch (err) { reject(err); }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  const text = JSON.stringify(payload || {}, jsonReplacer);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

function jsonReplacer(key, value) {
  if (key === "error" && value instanceof Error) {
    return serializeError(value);
  }
  return value;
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
  if (error.response && error.response.data !== undefined) out.response = error.response.data;
  return out;
}

function requireOption(value, name) {
  if (!value) throw new Error(`createBrokerApiServer requires ${name}`);
  return value;
}

module.exports = {
  createBrokerApiServer,
  handleRequest,
  isAuthorized,
  isLocalRequest,
};
