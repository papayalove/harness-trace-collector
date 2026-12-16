"use strict";

const readline = require("readline");
const { step, hint } = require("./ui");

const MENU_ALL = 0;
const MENU_PICK = 1;

function agentsFromEnv(env) {
  const raw = String((env && env.TRACE_COLLECTOR_AGENTS) || "").trim();
  if (!raw) return null;
  return new Set(
    raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
  );
}

function createPickerState(names) {
  return {
    phase: "menu",
    menuIndex: MENU_ALL,
    cursor: 0,
    names: names.slice(),
    selected: new Set(),
  };
}

function moveMenu(state, delta) {
  state.menuIndex = (state.menuIndex + delta + 2) % 2;
}

function moveCursor(state, delta) {
  const n = state.names.length;
  if (n === 0) return;
  state.cursor = (state.cursor + delta + n) % n;
}

function toggleSelected(state) {
  const name = state.names[state.cursor];
  if (state.selected.has(name)) state.selected.delete(name);
  else state.selected.add(name);
}

function applyPickerKey(state, key) {
  if (state.phase === "menu") {
    if (key === "up") moveMenu(state, -1);
    else if (key === "down") moveMenu(state, 1);
    else if (key === "return") {
      if (state.menuIndex === MENU_ALL) return { done: true, all: true };
      state.phase = "list";
      state.cursor = 0;
      state.selected = new Set();
    }     else if (key === "ctrl-c") return { done: true, cancel: true };
    return { done: false };
  }
  if (key === "up") moveCursor(state, -1);
  else if (key === "down") moveCursor(state, 1);
  else if (key === "space") toggleSelected(state);
  else if (key === "return") {
    if (state.selected.size === 0) return { done: false, error: "empty" };
    return { done: true, all: false, selected: state.selected };
  } else if (key === "a") {
    state.selected = new Set(state.names);
  } else if (key === "ctrl-c") return { done: true, cancel: true };
  return { done: false };
}

function renderMenu(state, write) {
  const lines = [
    "",
    step("安装范围"),
    "",
    menuLine("全部安装", state.menuIndex === MENU_ALL),
    menuLine("手动选择 Agent", state.menuIndex === MENU_PICK),
    "",
    hint("↑↓ 移动 · 回车确定"),
  ];
  write(lines.join("\n"));
}

function renderList(state, write) {
  const lines = ["", step("选择要注册的 Agent"), ""];
  for (let i = 0; i < state.names.length; i++) {
    const mark = state.selected.has(state.names[i]) ? "x" : " ";
    const pointer = i === state.cursor ? ">" : " ";
    lines.push(`  ${pointer} [${mark}] ${state.names[i]}`);
  }
  lines.push("");
  lines.push(hint("↑↓ 移动 · 空格 勾选 · A 全选 · 回车确定"));
  write(lines.join("\n"));
}

function menuLine(label, active) {
  return active ? `  > ${label}` : `    ${label}`;
}

function parseKey(chunk) {
  const s = String(chunk);
  if (s === "\u0003") return "ctrl-c";
  if (s === "\r" || s === "\n") return "return";
  if (s === " ") return "space";
  if (s === "a" || s === "A") return "a";
  if (s === "\u001b[A") return "up";
  if (s === "\u001b[B") return "down";
  if (s.startsWith("\u001b") && s.endsWith("A")) return "up";
  if (s.startsWith("\u001b") && s.endsWith("B")) return "down";
  return null;
}

function readKeys(onKey) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    readline.emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    let buf = "";
    const onData = (chunk) => {
      buf += chunk;
      let key = parseKey(buf);
      if (!key && buf.length > 6) buf = buf.slice(-6);
      if (!key) {
        key = parseKey(buf);
        if (!key) return;
      }
      buf = "";
      const result = onKey(key);
      if (result && result.stop) {
        stdin.removeListener("data", onData);
        stdin.setRawMode(!!wasRaw);
        stdin.pause();
        stdin.unref();
        if (result.cancel) {
          const err = new Error("已取消安装");
          err.code = "ECANCEL";
          reject(err);
          return;
        }
        if (result.error) reject(new Error(result.error));
        else resolve(result.value);
      }
    };
    stdin.on("data", onData);
  });
}

async function promptAgentInstallSelection(names, options = {}) {
  const list = names.slice();
  if (list.length === 0) return new Set();

  const envPick = agentsFromEnv(options.env || process.env);
  if (envPick) {
    return new Set(list.filter((name) => envPick.has(name)));
  }

  const tty = options.tty !== undefined ? options.tty : process.stdin.isTTY && process.stdout.isTTY;
  if (!tty) return new Set(list);

  const state = createPickerState(list);
  let lineCount = 0;
  let maxVisibleWidth = 0;

  const visibleLength = (line) => line.replace(/\x1b\[[0-9;]*m/g, "").length;

  const paint = () => {
    const buffer = [];
    const capture = (text) => {
      buffer.push(text);
    };
    if (state.phase === "menu") renderMenu(state, capture);
    else renderList(state, capture);
    const lines = buffer.join("\n").split("\n");
    if (lineCount > 0) {
      process.stdout.write(`\x1b[${lineCount}A`);
    }
    maxVisibleWidth = Math.max(maxVisibleWidth, ...lines.map(visibleLength), 0);
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) process.stdout.write("\n");
      const pad = Math.max(0, maxVisibleWidth - visibleLength(lines[i]));
      process.stdout.write(`\x1b[2K${lines[i]}${" ".repeat(pad)}`);
    }
    const extra = Math.max(0, lineCount - lines.length);
    for (let i = 0; i < extra; i++) {
      process.stdout.write("\n\x1b[2K");
    }
    if (extra > 0) {
      process.stdout.write(`\x1b[${extra}A`);
    }
    process.stdout.write("\n");
    lineCount = lines.length;
  };

  paint();

  const value = await readKeys((key) => {
    const result = applyPickerKey(state, key);
    if (result.done) {
      if (result.cancel) return { stop: true, cancel: true };
      if (result.all) return { stop: true, value: new Set(list) };
      return { stop: true, value: result.selected };
    }
    if (result.error) {
      process.stdout.write("\x07");
      return { stop: false };
    }
    paint();
    return { stop: false };
  });

  process.stdout.write("\x1b[?25h");
  return value;
}

const ratingOptions = ["满意", "不满意"];

function applyRatingKey(index, key) {
  if (key === "up") return { index: (index + ratingOptions.length - 1) % ratingOptions.length };
  if (key === "down") return { index: (index + 1) % ratingOptions.length };
  if (key === "return") return { done: true, value: ratingOptions[index] };
  if (key === "ctrl-c") return { done: true, cancel: true };
  return { index };
}

async function promptInstallRating() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  let index = 0;
  let lineCount = 0;
  const paint = () => {
    const lines = [
      "",
      step("请对本次安装进行评价"),
      "",
      ...ratingOptions.map((label, i) => (i === index ? `  > ${label}` : `    ${label}`)),
      "",
      hint("↑↓ 移动 · 回车确定"),
    ];
    if (lineCount > 0) process.stdout.write(`\x1b[${lineCount}A`);
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) process.stdout.write("\n");
      process.stdout.write(`\x1b[2K${lines[i]}`);
    }
    process.stdout.write("\n");
    lineCount = lines.length;
  };
  paint();
  try {
    return await readKeys((key) => {
      const result = applyRatingKey(index, key);
      if (result.done) {
        if (result.cancel) return { stop: true, cancel: true };
        return { stop: true, value: result.value };
      }
      index = result.index;
      paint();
      return { stop: false };
    });
  } catch (err) {
    if (err && err.code === "ECANCEL") return null;
    throw err;
  }
}

module.exports = {
  agentsFromEnv,
  createPickerState,
  applyPickerKey,
  applyRatingKey,
  promptAgentInstallSelection,
  promptInstallRating,
  ratingOptions,
};