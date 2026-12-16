"use strict";

const path = require("path");

function collectorFileName(platform, arch) {
  if (platform === "win32") return "collector.exe";
  if (platform === "darwin" && arch === "arm64") return "collector-darwin-arm64";
  if (platform === "darwin") return "collector-darwin-amd64";
  return "collector";
}

function samePath(a, b) {
  const left = path.resolve(a);
  const right = path.resolve(b);
  if (process.platform === "win32") return left.toLowerCase() === right.toLowerCase();
  return left === right;
}

function addUniquePath(list, pluginPath) {
  const current = Array.isArray(list) ? list.slice() : [];
  const abs = path.resolve(pluginPath);
  if (current.some((item) => typeof item === "string" && samePath(item, abs))) return current;
  current.push(abs);
  return current;
}

function isCollectorInstall(item, folderName) {
  if (typeof item !== "string") return false;
  const base = item.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop();
  return base.toLowerCase() === folderName.toLowerCase();
}

function replaceCollectorPath(list, pluginPath) {
  const folderName = path.basename(pluginPath);
  const kept = (Array.isArray(list) ? list : []).filter((item) => !isCollectorInstall(item, folderName));
  kept.push(path.resolve(pluginPath));
  return kept;
}

function mergeNamedList(doc, key, pluginPath) {
  const next = doc && typeof doc === "object" && !Array.isArray(doc) ? { ...doc } : {};
  next[key] = replaceCollectorPath(next[key], pluginPath);
  return next;
}

function mergeOpenclawConfig(doc, pluginPath) {
  const next = doc && typeof doc === "object" && !Array.isArray(doc) ? { ...doc } : {};
  const plugins = { ...(next.plugins || {}) };
  const load = { ...(plugins.load || {}) };
  load.paths = replaceCollectorPath(load.paths, pluginPath);
  const entries = { ...(plugins.entries || {}) };
  const prev = entries["openclaw-collector"] || {};
  entries["openclaw-collector"] = {
    ...prev,
    enabled: true,
    hooks: { ...(prev.hooks || {}), allowConversationAccess: true },
  };
  plugins.load = load;
  plugins.entries = entries;
  next.plugins = plugins;
  return next;
}

function patchClaudeHooks(text, platform, arch) {
  const name = collectorFileName(platform, arch);
  return text.replaceAll('bin/collector.exe', `bin/${name}`);
}

function shouldAutoInstall(env, fromPostinstall) {
  if (env.TRACE_COLLECTOR_SKIP_INSTALL === "1") return false;
  if (!fromPostinstall) return true;
  return env.npm_config_global === "true" || env.TRACE_COLLECTOR_INSTALL === "1";
}

module.exports = {
  collectorFileName,
  samePath,
  addUniquePath,
  replaceCollectorPath,
  mergeNamedList,
  mergeOpenclawConfig,
  patchClaudeHooks,
  shouldAutoInstall,
};
