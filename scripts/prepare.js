"use strict";

// 不要把这个脚本注册成 npm 的 prepare / install / prepack / build。
// npm 安装 github: 仓库时会在临时目录里再跑一次这些脚本；在 Windows 上这次安装会继承 --global，
// 把全局包接成临时目录的链接，随后临时目录被删掉，scripts/install.js 就没了。

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { payloadFiles } = require("./files");

const packageRoot = path.resolve(__dirname, "..");
const payloadRoot = path.join(packageRoot, "payload");
const repoRoot = path.resolve(packageRoot, "..", "codex-addon");

function payloadReady() {
  return fs.existsSync(path.join(payloadRoot, ".codex-plugin", "plugin.json"));
}

function repoReady() {
  return fs.existsSync(path.join(repoRoot, ".codex-plugin", "plugin.json"));
}

function main() {
  if (!repoReady()) {
    if (payloadReady()) return;
    console.error("trace-collector: 找不到源码仓库，payload 也还没准备好。");
    process.exit(1);
  }
  const missing = [];
  for (const rel of payloadFiles) {
    const from = path.join(repoRoot, ...rel.split("/"));
    if (!fs.existsSync(from)) missing.push(rel);
  }
  if (missing.length) {
    console.error("trace-collector: 源码里缺少这些用户可见文件：");
    for (const rel of missing) console.error("  " + rel);
    process.exit(1);
  }
  fs.rmSync(payloadRoot, { recursive: true, force: true });
  for (const rel of payloadFiles) {
    const from = path.join(repoRoot, ...rel.split("/"));
    const to = path.join(payloadRoot, ...rel.split("/"));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  buildCollectorsWithoutToken();
  console.log(`trace-collector: 已放入 payload，共 ${payloadFiles.length} 个文件。采集程序不带内置令牌。`);
}

function builtinToken() {
  const src = fs.readFileSync(path.join(repoRoot, "internal", "engine", "gitee_token.go"), "utf8");
  const match = src.match(/var builtinGiteeToken = "([^"]*)"/);
  if (!match || match[1] === "") {
    console.error("trace-collector: 源码里的内置令牌没有读到，无法确认采集程序已去掉令牌。");
    process.exit(1);
  }
  return match[1];
}

function buildCollectorsWithoutToken() {
  const targets = [
    ["windows", "amd64", "collector.exe"],
    ["linux", "amd64", "collector"],
    ["darwin", "amd64", "collector-darwin-amd64"],
    ["darwin", "arm64", "collector-darwin-arm64"],
  ];
  const built = path.join(packageRoot, ".built");
  fs.rmSync(built, { recursive: true, force: true });
  fs.mkdirSync(built, { recursive: true });
  for (const [goos, goarch, name] of targets) {
    const out = path.join(built, name);
    const result = spawnSync("go", ["build", "-tags", "collectornotoken", "-o", out, "./cmd/collector"], {
      cwd: repoRoot,
      env: { ...process.env, CGO_ENABLED: "0", GOOS: goos, GOARCH: goarch },
      encoding: "utf8",
    });
    if (result.status !== 0) {
      console.error(result.stdout || "");
      console.error(result.stderr || "");
      console.error(`trace-collector: 编译 ${name} 失败`);
      process.exit(result.status || 1);
    }
    if (fs.readFileSync(out).includes(builtinToken())) {
      console.error(`trace-collector: ${name} 仍包含内置令牌`);
      process.exit(1);
    }
  }
  const bins = payloadFiles.filter((rel) => targets.some((item) => rel.endsWith("/" + item[2]) || rel === item[2]));
  for (const rel of bins) {
    const name = path.posix.basename(rel);
    fs.copyFileSync(path.join(built, name), path.join(payloadRoot, ...rel.split("/")));
  }
  fs.rmSync(built, { recursive: true, force: true });
}

main();
