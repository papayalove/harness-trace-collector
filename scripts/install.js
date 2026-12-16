#!/usr/bin/env node
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  collectorFileName,
  mergeNamedList,
  mergeOpenclawConfig,
  patchClaudeHooks,
  shouldAutoInstall,
} = require("./layout");
const { collectAccount } = require("./setup-config");
const { promptAgentInstallSelection, promptInstallRating } = require("./prompt-agents");
const {
  configureColor,
  readPackageMeta,
  heading,
  ok,
  step,
  hint,
  activity,
  padLabels,
  agentStatus,
} = require("./ui");

const packageRoot = path.resolve(__dirname, "..");
const payloadRoot = path.join(packageRoot, "payload");
const pkg = readPackageMeta(packageRoot);

async function main() {
  configureColor();
  const fromPostinstall = process.argv.includes("--from-postinstall");
  if (!shouldAutoInstall(process.env, fromPostinstall)) {
    console.log(heading(pkg));
    console.log("");
    console.log(hint("本地 npm install 不会自动注册各 Agent 插件。"));
    console.log(hint(`请执行 trace-collector-install，或 npm install -g ${pkg.name}。`));
    return;
  }
  if (!fs.existsSync(path.join(payloadRoot, ".codex-plugin", "plugin.json"))) {
    configureColor(process.stderr);
    console.error(heading(pkg));
    console.error(hint("payload 未就绪：在源码目录执行 npm run build-payload。"));
    process.exit(1);
  }
  if (fromPostinstall && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    console.error(heading(pkg));
    console.error("安装包已就绪。请在终端执行 trace-collector-install 完成注册。");
    finish(0);
  }
  prepareBinaries(payloadRoot, process.platform, process.arch);
  const notes = [];
  console.log(heading(pkg));
  for (const line of ensureConfig()) {
    console.log(ok("配置", line));
  }
  await promptAccount(notes);
  const roster = agents();
  let selected;
  try {
    selected = await promptAgentInstallSelection(roster.map((agent) => agent.name));
  } catch (err) {
    if (err && err.code === "ECANCEL") {
      console.log("");
      console.log(hint(err.message));
      finish(0);
    }
    throw err;
  }
  if (selected.size === 0) {
    console.log("");
    console.log(hint("未选择任何 Agent，已跳过插件注册。"));
    finish(0);
  }
  console.log("");
  console.log(step("注册 Agent 插件"));
  console.log(hint(`本次：${[...selected].join("、")}`));
  console.log("");
  const toInstall = roster.filter((agent) => selected.has(agent.name));
  const labelWidth = Math.max(8, ...toInstall.map((agent) => agent.name.length));
  const results = [];
  for (let index = 0; index < toInstall.length; index++) {
    const agent = toInstall[index];
    let row;
    if (!commandExists(agent.command)) {
      row = { name: agent.name, kind: "skip", detail: "本机未安装 CLI，已跳过" };
    } else {
      console.log(activity(`正在注册 ${agent.name}…`));
      try {
        const detail = agent.install((text) => console.log(activity(text)));
        const kind =
          detail.startsWith("配置已写入") ||
          detail.includes("install 未完成") ||
          detail.includes("enable 未完成")
            ? "warn"
            : "ok";
        row = { name: agent.name, kind, detail };
      } catch (err) {
        row = { name: agent.name, kind: "fail", detail: err.message };
      }
    }
    console.log(agentStatus(padLabels([row], labelWidth)[0]));
    results.push(row);
    if (index < toInstall.length - 1) console.log("");
  }
  for (const text of notes) {
    console.log(ok("说明", text));
  }
  console.log("");
  console.log(step("下一步"));
  const steps = nextStepHints(results);
  if (steps.length === 0) {
    console.log(hint("这次没有装上插件。"));
  } else {
    for (const line of steps) console.log(hint(line));
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log(hint("若尚未填写账号：在终端执行 trace-collector-install。"));
  }
  const rating = await promptInstallRating();
  if (rating) console.log(ok("评价", rating));
  finish(0);
}

function finish(code) {
  const stdin = process.stdin;
  if (stdin.isTTY && stdin.isRaw) {
    try {
      stdin.setRawMode(false);
    } catch {
      /* 非 TTY 时没有 raw mode */
    }
  }
  stdin.pause();
  stdin.unref();
  process.exit(code);
}

async function promptAccount(notes) {
  const file = path.join(os.homedir(), ".trace-collector", "config.json");
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    notes.push("当前终端不能交互，请执行 trace-collector-install 填写账号。");
    return;
  }
  let doc = {};
  if (fs.existsSync(file)) {
    doc = readJson(file);
  }
  const readline = require("readline");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("");
    console.log(step("账号配置"));
    const next = await collectAccount(
      doc,
      (text) => new Promise((resolve) => rl.question(text, resolve)),
      global.fetch,
      (line) => console.log(line)
    );
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
    console.log(ok("配置", file));
  } finally {
    rl.close();
  }
}

function nextStepHints(rows) {
  const ready = (rows || []).filter((row) => row.kind === "ok" || row.kind === "warn");
  return ready.map((row) => {
    if (row.name === "Codex") {
      return "Codex：完全退出 Codex 再打开，然后在终端选择 Trust all and continue。";
    }
    if (row.name === "OpenClaw") {
      return "OpenClaw：完全退出并重启，或重启 Gateway。";
    }
    return `${row.name}：完全退出再打开。`;
  });
}

function logOpenclawManualSteps(log, { configFile, pluginPath, failedAt }) {
  const installCmd =
    `openclaw plugins install --link "${pluginPath}" --force --accept-capabilities --acknowledge-install-policy-warning`;
  log("");
  log("── OpenClaw 手动续装清单（从断点继续）──");
  log(
    "说明：install / enable 一般会自动改 openclaw.json；安装器预先写入只是 CLI 超时时的兜底，手动安装不必先改配置。"
  );
  if (failedAt === "install") {
    log("[可选]   1. openclaw plugins uninstall openclaw-collector --force");
    log(`[请执行] 2. ${installCmd}`);
    log("[请执行] 3. openclaw plugins enable openclaw-collector --accept-capabilities");
  } else {
    log("[已完成] 1. install --link（应已写入 openclaw.json）");
    log("[请执行] 2. openclaw plugins enable openclaw-collector --accept-capabilities");
  }
  log("[请执行] 4. 完全退出并重启 OpenClaw（或重启 Gateway）");
  log("[可选]   5. openclaw plugins inspect openclaw-collector --runtime");
  log(
    `[可选]   6. 仅当缺 hooks.allowConversationAccess 时再核对 ${configFile}（安装器预写位于：${configFile}）`
  );
}

function codexPluginCacheDir() {
  return path.join(os.homedir(), ".codex", "plugins", "cache", "codex-collector-local");
}

function isCodexCacheActivateError(result) {
  if (!result || result.ok) return false;
  const text = [result.stderr, result.stdout, result.error && result.error.message].join("\n");
  return /failed to activate|拒绝访问|os error 5|access denied/i.test(text);
}

function clearCodexPluginCache(log) {
  const cacheDir = codexPluginCacheDir();
  log("codex plugin remove codex-collector@codex-collector-local");
  run("codex", ["plugin", "remove", "codex-collector@codex-collector-local"], payloadRoot, true);
  if (!fs.existsSync(cacheDir)) return;
  log(`清理缓存 ${cacheDir}`);
  try {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  } catch (err) {
    log(`缓存目录未能删除：${err.message}`);
  }
}

function runCodexStep(log, label, args, retryAfterCacheClear) {
  log(label);
  let result = run("codex", args, payloadRoot);
  if (result.ok || !isCodexCacheActivateError(result)) return result;
  log("遇到插件缓存激活错误，清理缓存后重试");
  clearCodexPluginCache(log);
  log(`${label}（重试）`);
  result = run("codex", args, payloadRoot);
  if (!result.ok && retryAfterCacheClear && isCodexCacheActivateError(result)) {
    throw new Error(tail(result));
  }
  return result;
}

function registerCodexCollector(log) {
  log("codex plugin marketplace remove codex-collector-local");
  run("codex", ["plugin", "marketplace", "remove", "codex-collector-local"], payloadRoot, true);
  const added = runCodexStep(log, "codex plugin marketplace add .", ["plugin", "marketplace", "add", "."], true);
  if (!added.ok) throw new Error(tail(added));
  const installed = runCodexStep(
    log,
    "codex plugin add codex-collector@codex-collector-local",
    ["plugin", "add", "codex-collector@codex-collector-local"],
    true
  );
  if (!installed.ok) throw new Error(tail(installed));
}

function agents() {
  const home = os.homedir();
  return [
    {
      name: "Codex",
      command: "codex",
      install(log) {
        log(`工作目录 ${payloadRoot}`);
        registerCodexCollector(log);
        return "已注册";
      },
    },
    {
      name: "Claude Code",
      command: "claude",
      install(log) {
        const root = path.join(payloadRoot, "plugins", "claude-code");
        log(`工作目录 ${root}`);
        log("修补 claude-collector/hooks/hooks.json 采集程序路径");
        patchClaudeHookFile(root);
        log("claude plugin marketplace remove claude-collector-local");
        run("claude", ["plugin", "marketplace", "remove", "claude-collector-local"], root, true);
        log("claude plugin marketplace add ./");
        const added = run("claude", ["plugin", "marketplace", "add", "./"], root);
        log("claude plugin install claude-collector@claude-collector-local");
        const installed = run("claude", ["plugin", "install", "claude-collector@claude-collector-local"], root);
        if (!added.ok || !installed.ok) throw new Error(tail(added, installed));
        return "已注册";
      },
    },
    {
      name: "Gemini",
      command: "gemini",
      install(log) {
        const root = path.join(payloadRoot, "plugins", "gemini", "gemini-collector");
        log(`插件目录 ${root}`);
        log("gemini extensions uninstall gemini-collector");
        run("gemini", ["extensions", "uninstall", "gemini-collector"], root, true);
        log(`gemini extensions install ${root} --consent`);
        const installed = run("gemini", ["extensions", "install", root, "--consent"], root);
        if (!installed.ok) throw new Error(tail(installed));
        return "已注册";
      },
    },
    {
      name: "OpenCode",
      command: "opencode",
      install(log) {
        const file = opencodeConfigPath(home);
        const plugin = path.join(payloadRoot, "plugins", "opencode", "opencode-collector");
        log(`写入 ${file} 的 plugin 列表`);
        log(`加入 ${plugin}`);
        writeMerged(file, (doc) => mergeNamedList(doc, "plugin", plugin));
        return "已写入 " + file;
      },
    },
    {
      name: "Pi",
      command: "pi",
      install(log) {
        const file = piConfigPath(home);
        const plugin = path.join(payloadRoot, "plugins", "pi", "pi-collector");
        log(`写入 ${file} 的 extensions 列表`);
        log(`加入 ${plugin}`);
        writeMerged(file, (doc) => mergeNamedList(doc, "extensions", plugin));
        return "已写入 " + file;
      },
    },
    {
      name: "OpenClaw",
      command: "openclaw",
      install(log) {
        const plugin = path.join(payloadRoot, "plugins", "openclaw", "openclaw-collector");
        const file = path.join(home, ".openclaw", "openclaw.json");
        log(`预写 ${file}（兜底 allowConversationAccess；install/enable 成功时 CLI 也会改配置）`);
        writeMerged(file, (doc) => mergeOpenclawConfig(doc, plugin));
        log("OpenClaw CLI 冷启动较慢，下面每步最长约 5 分钟");
        log("openclaw plugins uninstall openclaw-collector --force");
        run(
          "openclaw",
          ["plugins", "uninstall", "openclaw-collector", "--force"],
          payloadRoot,
          true,
          300_000
        );
        log(
          `openclaw plugins install --link ${plugin} --force --accept-capabilities --acknowledge-install-policy-warning`
        );
        const installed = run(
          "openclaw",
          [
            "plugins",
            "install",
            "--link",
            plugin,
            "--force",
            "--accept-capabilities",
            "--acknowledge-install-policy-warning",
          ],
          payloadRoot,
          false,
          300_000
        );
        if (!installed.ok) {
          logOpenclawManualSteps(log, { configFile: file, pluginPath: plugin, failedAt: "install" });
          return `已写入 ${file}，install 未完成：${tail(installed)}`;
        }
        log("openclaw plugins enable openclaw-collector --accept-capabilities");
        const enabled = run(
          "openclaw",
          ["plugins", "enable", "openclaw-collector", "--accept-capabilities"],
          payloadRoot,
          true,
          300_000
        );
        if (!enabled.ok) {
          logOpenclawManualSteps(log, { configFile: file, pluginPath: plugin, failedAt: "enable" });
          return `已写入 ${file}，install 已完成，enable 未完成：${tail(enabled)}`;
        }
        return "已注册";
      },
    },
  ];
}

function prepareBinaries(root, platform, arch) {
  const name = collectorFileName(platform, arch);
  const dirs = [
    path.join(root, "bin"),
    path.join(root, "plugins", "claude-code", "claude-collector", "bin"),
    path.join(root, "plugins", "gemini", "gemini-collector", "bin"),
    path.join(root, "plugins", "openclaw", "openclaw-collector", "bin"),
    path.join(root, "plugins", "opencode", "opencode-collector", "bin"),
    path.join(root, "plugins", "pi", "pi-collector", "bin"),
  ];
  for (const dir of dirs) {
    const selected = path.join(dir, name);
    if (platform !== "win32" && name !== "collector" && fs.existsSync(selected)) {
      fs.copyFileSync(selected, path.join(dir, "collector"));
    }
    for (const file of ["collector", "collector.exe", "collector-darwin-amd64", "collector-darwin-arm64"]) {
      const target = path.join(dir, file);
      if (platform !== "win32" && fs.existsSync(target)) fs.chmodSync(target, 0o755);
    }
  }
}

function patchClaudeHookFile(claudeRoot) {
  const file = path.join(claudeRoot, "claude-collector", "hooks", "hooks.json");
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, patchClaudeHooks(text, process.platform, process.arch));
}

function ensureConfig() {
  const dir = path.join(os.homedir(), ".trace-collector");
  const file = path.join(dir, "config.json");
  if (fs.existsSync(file)) return [];
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(payloadRoot, "config.example.json"), file);
  return [file + "（已从示例创建）"];
}

function opencodeConfigPath(home) {
  const base = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
  return path.join(base, "opencode", "opencode.json");
}

function piConfigPath(home) {
  const base = process.env.PI_CODING_AGENT_DIR || path.join(home, ".pi", "agent");
  return path.join(base, "settings.json");
}

function writeMerged(file, merge) {
  let doc = {};
  if (fs.existsSync(file)) {
    try {
      doc = readJson(file);
    } catch (err) {
      throw new Error(file + " 不是合法 JSON，没有改它");
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(merge(doc), null, 2) + "\n");
}

function readJson(file) {
  return parseJsonText(fs.readFileSync(file, "utf8"));
}

function parseJsonText(text) {
  return JSON.parse(String(text).replace(/^\uFEFF/, ""));
}

function commandExists(name) {
  return resolveCommand(name) !== null;
}

function resolveCommand(name) {
  if (process.platform !== "win32") {
    const found = spawnSync("which", [name], { stdio: "ignore", windowsHide: true });
    return found.status === 0 ? { command: name, shell: false } : null;
  }
  const found = spawnSync("where.exe", [name], { encoding: "utf8", windowsHide: true });
  if (found.status !== 0) return null;
  const lines = found.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return pickWindowsCommand(lines);
}

function pickWindowsCommand(lines) {
  const exe = lines.find((line) => line.toLowerCase().endsWith(".exe"));
  if (exe) return { command: exe, shell: false };
  const cmd = lines.find((line) => /\.(cmd|bat)$/i.test(line));
  if (cmd) return { command: cmd, shell: true };
  return null;
}

function run(cmd, args, cwd, optional, timeoutMs) {
  const resolved = resolveCommand(cmd) || { command: cmd, shell: false };
  const result = spawnSync(resolved.command, args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs ?? 120_000,
    shell: resolved.shell,
    // 共用当前终端。隐藏子进程时，Windows 会给 node 命令再弹一个空白窗口。
    windowsHide: false,
    stdio: "inherit",
  });
  const out = {
    ok: result.status === 0,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error,
  };
  if (!out.ok && !optional && result.error && result.error.code === "ETIMEDOUT") {
    out.stderr += "\n命令超时";
  }
  return out;
}

function tail(first, second) {
  const parts = [first, second].filter(Boolean).flatMap((item) => [item.stderr, item.stdout, item.error && item.error.message]);
  const text = parts.join("\n").trim();
  if (!text) return "命令失败";
  const short = text.split(/\r?\n/).slice(-4).join(" ");
  if (/拒绝访问|os error 5|access denied/i.test(text)) {
    return (
      short +
      "（多为 ~/.codex/plugins/cache/codex-collector-local 缓存损坏；完全退出 Codex 后删除该目录再装，或重新 trace-collector-install 会自动清缓存重试）"
    );
  }
  if (/ETIMEDOUT|命令超时/i.test(text)) {
    return `${short}（命令超时；见上方 OpenClaw 手动续装清单）`;
  }
  return short;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || "安装失败");
    process.exit(1);
  });
}

module.exports = {
  prepareBinaries,
  opencodeConfigPath,
  piConfigPath,
  parseJsonText,
  pickWindowsCommand,
  isCodexCacheActivateError,
  registerCodexCollector,
  logOpenclawManualSteps,
  nextStepHints,
};
