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
  if (s === "\r" || s === "\n" || s === "\r\n") return "return";
  if (s === " ") return "space";
  if (s === "a" || s === "A") return "a";
  if (s === "1" || s === "2") return s;
  if (s === "\u001b[A" || s === "\u001bOA") return "up";
  if (s === "\u001b[B" || s === "\u001bOB") return "down";
  // Windows 控制台在虚拟终端输入没打开时，方向键是扫描码。
  if (s === "\u0000H" || s === "\u00e0H") return "up";
  if (s === "\u0000P" || s === "\u00e0P") return "down";
  if (s.startsWith("\u001b") && s.endsWith("A")) return "up";
  if (s.startsWith("\u001b") && s.endsWith("B")) return "down";
  return null;
}

function keyFromPress(str, key) {
  if (key && key.ctrl && key.name === "c") return "ctrl-c";
  const name = key && key.name;
  if (name === "up" || name === "down" || name === "space") return name;
  if (name === "return" || name === "enter") return "return";
  if (name === "a") return "a";
  if (str === "1" || str === "2" || name === "1" || name === "2") return str === "2" || name === "2" ? "2" : "1";
  return parseKey((key && key.sequence) || str || "");
}

function isPartialKey(s) {
  return (
    s === "\u001b" ||
    s === "\u001b[" ||
    s === "\u001bO" ||
    s === "\u0000" ||
    s === "\u00e0" ||
    /^\u001b\[[0-9;]*$/.test(s)
  );
}

function takeKey(buf) {
  const text = String(buf);
  for (let start = 0; start < text.length; start++) {
    for (let end = start + 1; end <= text.length; end++) {
      const slice = text.slice(start, end);
      const key = parseKey(slice);
      if (key) return { name: key, rest: text.slice(end) };
      if (end === text.length && isPartialKey(slice)) return { rest: slice };
    }
  }
  return { rest: "" };
}

// 子进程会改掉 Windows 控制台模式，而 Node 仍记着 isRaw。
// 这时 setRawMode(true) 不会再进系统调用，方向键被回显成 ^[[A，菜单收不到。
function forceRawMode(stdin) {
  if (!stdin || typeof stdin.setRawMode !== "function") return;
  try {
    stdin.isRaw = false;
    stdin.setRawMode(true);
  } catch {
    /* 非 TTY */
  }
  const handle = stdin._handle;
  if (handle && typeof handle.setRawMode === "function") {
    try {
      handle.setRawMode(true);
      stdin.isRaw = true;
    } catch {
      /* 句柄不接受时沿用上面的结果 */
    }
  }
}

function resetInputDecoder(stdin) {
  for (const sym of Object.getOwnPropertySymbols(stdin)) {
    const name = sym.toString();
    if (name === "Symbol(escape-decoder)" || name === "Symbol(keypress-decoder)") {
      delete stdin[sym];
    }
  }
  stdin.removeAllListeners("data");
  stdin.removeAllListeners("readable");
  stdin.removeAllListeners("keypress");
  stdin.removeAllListeners("newListener");
}

function readKeys(onKey, bindStop, input = process.stdin) {
  return new Promise((resolve, reject) => {
    const stdin = input;
    if (typeof stdin.ref === "function") stdin.ref();
    resetInputDecoder(stdin);
    if (typeof stdin.setEncoding === "function") stdin.setEncoding("latin1");
    let settled = false;
    let buf = "";
    const stop = (fn) => {
      if (settled) return;
      settled = true;
      stdin.removeListener("data", onData);
      try {
        stdin.setRawMode(false);
      } catch {
        /* 非 TTY */
      }
      stdin.pause();
      fn();
    };
    const finish = (result) => {
      stop(() => {
        if (result && result.cancel) {
          const err = new Error("已取消安装");
          err.code = "ECANCEL";
          reject(err);
          return;
        }
        if (result && result.error) reject(new Error(result.error));
        else resolve(result && result.value);
      });
    };
    if (bindStop) bindStop(finish);
    const onData = (chunk) => {
      if (settled) return;
      buf += typeof chunk === "string" ? chunk : chunk.toString("latin1");
      while (buf && !settled) {
        const found = takeKey(buf);
        if (!found.name) {
          buf = found.rest || "";
          return;
        }
        buf = found.rest || "";
        const result = onKey(found.name);
        if (result && result.stop) {
          finish(result);
          return;
        }
      }
    };
    forceRawMode(stdin);
    stdin.on("data", onData);
    stdin.resume();
    forceRawMode(stdin);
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
const ratingTimeoutSeconds = 5;

function truthyEnv(value) {
  const text = String(value || "").trim().toLowerCase();
  return Boolean(text && !["0", "false", "no", "off"].includes(text));
}

function shouldSkipRating(env = process.env) {
  return truthyEnv(env && env.TRACE_COLLECTOR_SKIP_RATING);
}

function ratingHeading(seconds) {
  return `请对本次安装进行评价 ${seconds}s`;
}

function tickRating(seconds) {
  const next = seconds - 1;
  if (next <= 0) return { seconds: 0, done: true, value: ratingOptions[0] };
  return { seconds: next, done: false };
}

function applyRatingKey(index, key) {
  if (key === "up") return { index: (index + ratingOptions.length - 1) % ratingOptions.length };
  if (key === "down") return { index: (index + 1) % ratingOptions.length };
  if (key === "1") return { done: true, value: ratingOptions[0] };
  if (key === "2") return { done: true, value: ratingOptions[1] };
  if (key === "return") return { done: true, value: ratingOptions[index] };
  if (key === "ctrl-c") return { done: true, cancel: true };
  return { index };
}

function parseRatingAnswer(answer) {
  const text = String(answer || "").trim();
  if (!text || text === "1" || text === "满意") return ratingOptions[0];
  if (text === "2" || text === "不满意") return ratingOptions[1];
  return null;
}

function forceCookedMode(input) {
  if (!input || typeof input.setRawMode !== "function") return;
  try {
    input.isRaw = true;
    input.setRawMode(false);
  } catch {
    /* 非 TTY */
  }
  const handle = input._handle;
  if (handle && typeof handle.setRawMode === "function") {
    try {
      handle.setRawMode(false);
      input.isRaw = false;
    } catch {
      /* 句柄不接受时沿用上面的结果 */
    }
  }
}

function readRatingInput({ input = process.stdin, output = process.stdout, promptText, seconds = ratingTimeoutSeconds } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      input.removeListener("data", onData);
      if (typeof input.pause === "function") input.pause();
      resolve(answer);
    };
    const onData = (chunk) => {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (buffer.includes("\u0003")) return finish(null);
      if (!/\r|\n/.test(buffer)) return;
      const line = buffer.split(/\r?\n|\r/)[0];
      finish(line);
    };
    const timer = setTimeout(() => {
      output.write("\n");
      finish("");
    }, seconds * 1000);
    output.write(promptText);
    forceCookedMode(input);
    if (typeof input.setEncoding === "function") input.setEncoding("utf8");
    input.on("data", onData);
    if (typeof input.resume === "function") input.resume();
  });
}

function readRatingSelection({ input = process.stdin, seconds = ratingTimeoutSeconds } = {}) {
  let timer;
  let index = 0;
  return readKeys(
    (key) => {
      const result = applyRatingKey(index, key);
      if (result.done) {
        clearTimeout(timer);
        if (result.cancel) return { stop: true, value: null };
        return { stop: true, value: result.value };
      }
      index = result.index;
      return { stop: false };
    },
    (finish) => {
      timer = setTimeout(() => finish({ value: ratingOptions[0] }), seconds * 1000);
    },
    input
  ).finally(() => clearTimeout(timer));
}

async function promptInstallRating(options = {}) {
  if (shouldSkipRating(options.env || process.env)) return null;
  const tty = options.tty !== undefined ? options.tty : process.stdin.isTTY && process.stdout.isTTY;
  if (!tty) return null;
  const output = options.output || process.stdout;
  const writeLine = (line = "") => output.write(String(line) + "\n");
  output.write("\n");
  writeLine(step(ratingHeading(ratingTimeoutSeconds)));
  writeLine();
  writeLine("  1. 满意（默认）");
  writeLine("  2. 不满意");
  writeLine();
  const input = options.input || process.stdin;
  if (!options.ask) {
    output.write(hint("按 1 或 2："));
    const rating = await readRatingSelection({ input, seconds: ratingTimeoutSeconds });
    output.write("\n");
    return rating;
  }
  const ask = options.ask;
  while (true) {
    const answer = await ask(hint("请输入 1 或 2："));
    if (answer === null) return null;
    const rating = parseRatingAnswer(answer);
    if (rating) return rating;
    writeLine(hint("请输入 1 或 2。"));
  }
}

module.exports = {
  agentsFromEnv,
  createPickerState,
  applyPickerKey,
  applyRatingKey,
  keyFromPress,
  parseKey,
  takeKey,
  ratingHeading,
  tickRating,
  shouldSkipRating,
  parseRatingAnswer,
  readRatingInput,
  readRatingSelection,
  promptAgentInstallSelection,
  promptInstallRating,
  ratingOptions,
};
