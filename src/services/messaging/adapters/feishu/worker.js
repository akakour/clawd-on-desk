"use strict";

const { parentPort } = require("node:worker_threads");
const { FeishuAdapter } = require("./index");
const { CONNECTION_STATES, PLATFORM_FEISHU } = require("../../types");

if (!parentPort) {
  throw new Error("Feishu worker requires parentPort");
}

let adapter = null;

function post(type, payload = {}) {
  parentPort.postMessage({ type, platform: PLATFORM_FEISHU, ...payload });
}

function postStatus(status, detail = {}) {
  post("status", { status, detail });
}

async function start(config) {
  if (adapter) await stop();
  postStatus(CONNECTION_STATES.CONNECTING);
  adapter = new FeishuAdapter();
  adapter.onEvent((event) => post("event", { event }));
  try {
    await adapter.start(config || {});
    postStatus(CONNECTION_STATES.ONLINE);
  } catch (error) {
    postStatus(CONNECTION_STATES.ERROR, { message: error && error.message ? error.message : String(error) });
    throw error;
  }
}

async function stop() {
  const current = adapter;
  adapter = null;
  if (current) await current.stop();
  postStatus(CONNECTION_STATES.DISCONNECTED);
}

async function sendMessage(message) {
  if (!adapter) throw new Error("Feishu adapter is not started");
  return adapter.sendMessage(message);
}

async function sendApprovalCard(card) {
  if (!adapter) throw new Error("Feishu adapter is not started");
  return adapter.sendApprovalCard(card);
}

async function updateMessage(update) {
  if (!adapter) throw new Error("Feishu adapter is not started");
  return adapter.updateMessage(update);
}

parentPort.on("message", async (message = {}) => {
  const id = message.id || null;
  try {
    let result = null;
    if (message.type === "start") result = await start(message.config);
    else if (message.type === "stop") result = await stop();
    else if (message.type === "sendMessage") result = await sendMessage(message.message);
    else if (message.type === "sendApprovalCard") result = await sendApprovalCard(message.card);
    else if (message.type === "updateMessage") result = await updateMessage(message.update);
    else throw new Error(`Unsupported Feishu worker message: ${message.type}`);
    if (id) post("response", { id, ok: true, result });
  } catch (error) {
    if (id) post("response", { id, ok: false, error: error && error.message ? error.message : String(error) });
  }
});

process.on("uncaughtException", (error) => {
  postStatus(CONNECTION_STATES.ERROR, { message: error && error.message ? error.message : String(error) });
});
