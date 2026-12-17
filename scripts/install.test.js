"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  collectorFileName,
  addUniquePath,
  mergeNamedList,
  mergeOpenclawConfig,
  patchClaudeHooks,
  shouldAutoInstall,
} = require("./layout");
const {
  parseJsonText,
  pickWindowsCommand,
  shellCommandLine,
  shouldStopCollector,
  revealCommandOutput,
  isCodexCacheActivateError,
  nextStepHints,
} = require("./install");
const { heading, padLabels, agentStatus } = require("./ui");

test("collector file follows the current platform", () => {
  assert.equal(collectorFileName("win32", "x64"), "collector.exe");
  assert.equal(collectorFileName("linux", "x64"), "collector");
  assert.equal(collectorFileName("darwin", "arm64"), "collector-darwin-arm64");
  assert.equal(collectorFileName("darwin", "x64"), "collector-darwin-amd64");
});

test("path lists keep existing entries and ignore the same path", () => {
  const merged = mergeNamedList({ plugin: ["D:/already/one"] }, "plugin", "D:/plugins/opencode-collector");
  assert.equal(merged.plugin[0], "D:/already/one");
  assert.equal(merged.plugin.length, 2);
  const again = addUniquePath(merged.plugin, merged.plugin[1]);
  assert.equal(again.length, 2);
});

test("an older collector path is replaced", () => {
  const merged = mergeNamedList(
    {
      plugin: [
        "D:/projects/ai/codex-addon/plugins/opencode/opencode-collector",
        "D:/npm/old/opencode-collector",
        "D:/other/plugin",
      ],
    },
    "plugin",
    "D:/npm/payload/plugins/opencode/opencode-collector"
  );
  assert.deepEqual(
    merged.plugin.map((item) => item.replace(/\\/g, "/")),
    ["D:/other/plugin", "D:/npm/payload/plugins/opencode/opencode-collector"]
  );
});

test("openclaw merge keeps other plugins and turns conversation access on", () => {
  const doc = mergeOpenclawConfig(
    { plugins: { entries: { other: { enabled: true } } } },
    "D:/plugins/openclaw"
  );
  assert.equal(doc.plugins.entries.other.enabled, true);
  assert.equal(doc.plugins.entries["openclaw-collector"].enabled, true);
  assert.equal(doc.plugins.entries["openclaw-collector"].hooks.allowConversationAccess, true);
  assert.equal(doc.plugins.load.paths.length, 1);
  const replaced = mergeOpenclawConfig(
    {
      plugins: {
        load: {
          paths: [
            "D:/projects/ai/codex-addon/plugins/openclaw/openclaw-collector",
            "D:/other/openclaw-plugin",
          ],
        },
        entries: { other: { enabled: true } },
      },
    },
    "D:/npm/payload/plugins/openclaw/openclaw-collector"
  );
  assert.deepEqual(
    replaced.plugins.load.paths.map((item) => item.replace(/\\/g, "/")),
    ["D:/other/openclaw-plugin", "D:/npm/payload/plugins/openclaw/openclaw-collector"]
  );
});

test("claude hooks point at the platform binary", () => {
  const text = '{"command":"\\"${CLAUDE_PLUGIN_ROOT}/bin/collector.exe\\" claude-hook"}';
  assert.equal(patchClaudeHooks(text, "linux", "x64").includes("/bin/collector.exe"), false);
  assert.match(patchClaudeHooks(text, "linux", "x64"), /\/bin\/collector\\/);
  assert.match(patchClaudeHooks(text, "darwin", "arm64"), /collector-darwin-arm64/);
  assert.match(patchClaudeHooks(text, "win32", "x64"), /collector\.exe/);
});

test("openclaw manual checklist marks the failed step", () => {
  const { logOpenclawManualSteps } = require("./install");
  const lines = [];
  logOpenclawManualSteps((text) => lines.push(text), {
    configFile: "C:\\Users\\me\\.openclaw\\openclaw.json",
    pluginPath: "D:\\plugins\\openclaw-collector",
    failedAt: "enable",
  });
  const text = lines.join("\n");
  assert.match(text, /install \/ enable 一般会自动改 openclaw\.json/);
  assert.match(text, /\[已完成\] 1\. install --link/);
  assert.match(text, /\[请执行\] 2\. openclaw plugins enable/);
  assert.doesNotMatch(text, /\[请执行\] 2\. openclaw plugins install/);
});

test("only a collector locking the codex cache is stopped", () => {
  const cache = "C:\\Users\\me\\.codex\\plugins\\cache\\codex-collector-local";
  const pids = new Set([42]);
  assert.equal(
    shouldStopCollector({ pid: 7, path: cache + "\\codex-collector\\0.2.6\\bin\\collector.exe" }, cache, pids),
    true
  );
  assert.equal(shouldStopCollector({ pid: 42, path: "" }, cache, pids), true);
  assert.equal(
    shouldStopCollector({ pid: 9, path: "C:\\other\\collector.exe" }, cache, pids),
    false
  );
});

test("only the last install attempt shows its error", () => {
  const failed = { ok: false, stderr: "os error 5" };
  assert.equal(revealCommandOutput(failed, { retry: true }), false);
  assert.equal(revealCommandOutput(failed, { silentFailure: true }), false);
  assert.equal(revealCommandOutput(failed), true);
  assert.equal(revealCommandOutput({ ok: true, stdout: "Added" }, { silentFailure: true }), true);
});

test("codex cache activate errors are detected", () => {
  assert.equal(isCodexCacheActivateError({ ok: true }), false);
  assert.equal(
    isCodexCacheActivateError({ ok: false, stderr: "failed to activate plugin cache entry: 拒绝访问。 (os error 5)" }),
    true
  );
});

test("failed install asks to quit that agent before retrying", () => {
  assert.deepEqual(nextStepHints([{ name: "Codex", kind: "fail" }, { name: "Gemini", kind: "skip" }]), [
    "这次没有装上插件。",
    "请确保完全退出 Codex 后再尝试安装。",
  ]);
  assert.deepEqual(
    nextStepHints([
      { name: "Codex", kind: "fail" },
      { name: "Claude Code", kind: "ok" },
    ]),
    [
      "请确保完全退出 Codex 后再尝试安装。",
      "Claude Code：完全退出再打开。",
    ]
  );
});

test("windows shell command is one string so node does not warn", () => {
  assert.equal(
    shellCommandLine("C:\\npm\\codex.cmd", ["plugin", "marketplace", "add", "."]),
    "C:\\npm\\codex.cmd plugin marketplace add ."
  );
  assert.equal(
    shellCommandLine("C:\\Program Files\\codex.cmd", ["extensions", "install", "D:\\My Plugins\\gemini"]),
    '"C:\\Program Files\\codex.cmd" extensions install "D:\\My Plugins\\gemini"'
  );
});

test("next steps follow the plugins that were installed", () => {
  assert.deepEqual(
    nextStepHints([
      { name: "Codex", kind: "ok" },
      { name: "Claude Code", kind: "ok" },
      { name: "Gemini", kind: "skip" },
      { name: "OpenClaw", kind: "warn" },
    ]),
    [
      "Codex：完全退出 Codex 再打开，然后在终端选择 Trust all and continue。",
      "Claude Code：完全退出再打开。",
      "OpenClaw：完全退出并重启，或重启 Gateway。",
    ]
  );
});

test("install heading follows trace dock style", () => {
  assert.equal(
    heading({ name: "trace-collector", version: "0.2.6", description: "六个采集插件" }),
    "trace-collector 0.2.6 · 六个采集插件"
  );
  const rows = padLabels([{ name: "Codex", kind: "ok", detail: "已注册" }]);
  assert.match(agentStatus(rows[0]), /^✓ Codex\s+已注册$/);
});

test("json with a byte order mark still parses", () => {
  assert.deepEqual(parseJsonText('\uFEFF{\r\n  "plugin": []\r\n}\r\n'), { plugin: [] });
});

test("windows command lookup prefers an exe and otherwise a cmd shim", () => {
  assert.deepEqual(
    pickWindowsCommand(["C:\\npm\\claude", "C:\\Links\\claude.exe", "C:\\npm\\claude.cmd"]),
    { command: "C:\\Links\\claude.exe", shell: false }
  );
  assert.deepEqual(pickWindowsCommand(["C:\\npm\\codex", "C:\\npm\\codex.cmd"]), {
    command: "C:\\npm\\codex.cmd",
    shell: true,
  });
  assert.equal(pickWindowsCommand(["C:\\npm\\codex.ps1"]), null);
});

test("postinstall only registers on a global install", () => {
  assert.equal(shouldAutoInstall({ npm_config_global: "true" }, true), true);
  assert.equal(shouldAutoInstall({}, true), false);
  assert.equal(shouldAutoInstall({ TRACE_COLLECTOR_INSTALL: "1" }, true), true);
  assert.equal(shouldAutoInstall({ TRACE_COLLECTOR_SKIP_INSTALL: "1", npm_config_global: "true" }, true), false);
  assert.equal(shouldAutoInstall({}, false), true);
});
