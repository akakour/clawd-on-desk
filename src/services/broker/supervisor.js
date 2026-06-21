"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { LocalBrokerClient } = require("./client");
const { getRuntimePaths, ensureRuntimeDir } = require("./runtime-paths");
const { readRuntimeInfo } = require("./singleton");

class LocalBrokerSupervisor {
  constructor(options = {}) {
    this.paths = options.paths || getRuntimePaths(options);
    this.entryPath = options.entryPath || path.join(__dirname, "entry.js");
    this.nodePath = options.nodePath || process.execPath;
    this.runAsNode = options.runAsNode ?? shouldRunAsNode(this.nodePath);
    this.client = options.client || new LocalBrokerClient({ paths: this.paths, timeoutMs: options.timeoutMs || 3000 });
    this.child = null;
    this.starting = null;
    this.log = options.log || (() => {});
  }

  async ensureRunning() {
    const existing = await this.checkHealth().catch(() => null);
    if (existing && existing.ok) return this.client;
    if (!this.starting) this.starting = this.spawnAndWait().finally(() => { this.starting = null; });
    return this.starting;
  }

  async checkHealth() {
    const info = readRuntimeInfo(this.paths);
    if (!info || !info.endpoint) return { ok: false, reason: "missing-runtime" };
    return this.client.health();
  }

  async spawnAndWait() {
    let childExit = null;
    if (!this.child || this.child.killed) {
      ensureRuntimeDir(this.paths);
      const logStream = fs.createWriteStream(this.paths.logFile, { flags: "a" });
      const env = { ...process.env };
      if (this.runAsNode) env.ELECTRON_RUN_AS_NODE = "1";
      this.child = spawn(this.nodePath, [this.entryPath], {
        detached: false,
        stdio: ["ignore", "pipe", "pipe"],
        env,
      });
      this.child.stdout.on("data", (chunk) => logStream.write(chunk));
      this.child.stderr.on("data", (chunk) => logStream.write(chunk));
      this.child.on("error", (err) => this.log("broker spawn error", err));
      this.child.on("exit", (code, signal) => {
        childExit = { code, signal };
        this.child = null;
        logStream.end();
        this.log("broker exited", childExit);
      });
    }
    const deadline = Date.now() + 5000;
    let lastError = null;
    while (Date.now() < deadline) {
      await delay(150);
      if (childExit) break;
      try {
        const health = await this.client.health();
        if (health && health.ok) return this.client;
      } catch (err) {
        lastError = err;
      }
    }
    if (childExit) throw new Error(`broker exited before healthy (code ${childExit.code ?? "null"}, signal ${childExit.signal || "none"})`);
    throw lastError || new Error("broker did not become healthy");
  }

  stop() {
    if (this.child && !this.child.killed) {
      try { this.child.kill("SIGTERM"); } catch {}
    }
    this.child = null;
  }
}

function shouldRunAsNode(filePath) {
  if (process.versions && process.versions.electron && filePath === process.execPath) return true;
  const name = String(filePath || "").split(/[\\/]/).pop().toLowerCase();
  return name === "electron" || name === "electron.exe" || name === "electron.app";
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  LocalBrokerSupervisor,
  shouldRunAsNode,
};
