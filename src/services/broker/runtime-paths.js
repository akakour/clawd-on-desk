"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const DEFAULT_BROKER_PORT = 37691;
const RUNTIME_DIR_NAME = "broker";
const TOKEN_FILE_NAME = "token";
const INFO_FILE_NAME = "runtime.json";
const LOCK_FILE_NAME = "broker.lock";

function getBaseDir(options = {}) {
  return options.baseDir
    || process.env.CLAWD_BROKER_DIR
    || path.join(os.homedir(), ".clawd", RUNTIME_DIR_NAME);
}

function getRuntimePaths(options = {}) {
  const baseDir = getBaseDir(options);
  return {
    baseDir,
    tokenFile: path.join(baseDir, TOKEN_FILE_NAME),
    infoFile: path.join(baseDir, INFO_FILE_NAME),
    lockFile: path.join(baseDir, LOCK_FILE_NAME),
    logFile: path.join(baseDir, "broker.log"),
  };
}

function ensureRuntimeDir(paths) {
  fs.mkdirSync(paths.baseDir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(paths.baseDir, 0o700); } catch {}
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeJsonFile(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try { fs.chmodSync(filePath, 0o600); } catch {}
}

module.exports = {
  DEFAULT_BROKER_PORT,
  getRuntimePaths,
  ensureRuntimeDir,
  readJsonFile,
  writeJsonFile,
};
