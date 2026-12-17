"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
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
  promptInstallRating,
  readRatingInput,
  readRatingSelection,
  promptAgentInstallSelection,
} = require("./prompt-agents");

function silentOutput() {
  return { write() {} };
}

function memoryInput() {
  const { EventEmitter } = require("node:events");
  const input = new EventEmitter();
  input.isRaw = false;
  input.setRawMode = (value) => {
    input.isRaw = value;
  };
  input.setEncoding = () => {};
  input.resume = () => {};
  input.pause = () => {};
  return input;
}test("env list selects agent names", () => {
  const picked = agentsFromEnv({ TRACE_COLLECTOR_AGENTS: "Codex, Pi" });
  assert.deepEqual([...picked], ["Codex", "Pi"]);
});

test("manual list requires at least one selection", () => {
  const state = createPickerState(["Codex", "Pi"]);
  state.phase = "list";
  const blocked = applyPickerKey(state, "return");
  assert.equal(blocked.done, false);
  applyPickerKey(state, "space");
  const ok = applyPickerKey(state, "return");
  assert.equal(ok.done, true);
  assert.deepEqual([...ok.selected], ["Codex"]);
});

test("menu all installs every agent", () => {
  const state = createPickerState(["Codex", "Claude Code"]);
  const done = applyPickerKey(state, "return");
  assert.equal(done.all, true);
});

test("rating keys move between satisfied and not", () => {
  assert.equal(applyRatingKey(0, "down").index, 1);
  assert.equal(applyRatingKey(1, "up").index, 0);
  assert.equal(applyRatingKey(1, "return").value, "不满意");
  assert.equal(applyRatingKey(0, "return").value, "满意");
  assert.equal(applyRatingKey(0, "2").value, "不满意");
  assert.equal(applyRatingKey(1, "1").value, "满意");
});

test("rating countdown ends on satisfied", () => {
  assert.equal(ratingHeading(5), "请对本次安装进行评价 5s");
  assert.deepEqual(tickRating(10), { seconds: 9, done: false });
  assert.deepEqual(tickRating(1), { seconds: 0, done: true, value: "满意" });
});

test("arrow sequence is taken out of a noisy buffer", () => {
  assert.deepEqual(takeKey("\u001b[A"), { name: "up", rest: "" });
  assert.deepEqual(takeKey("\u001b"), { rest: "\u001b" });
  assert.deepEqual(takeKey("x\u001b[B"), { name: "down", rest: "" });
  assert.deepEqual(takeKey("2\r\n"), { name: "2", rest: "\r\n" });
  assert.equal(takeKey("\u00e0P").name, "down");
});

test("rating uses line input and can be skipped by env", () => {
  assert.equal(shouldSkipRating({ TRACE_COLLECTOR_SKIP_RATING: "1" }), true);
  assert.equal(shouldSkipRating({ TRACE_COLLECTOR_SKIP_RATING: "true" }), true);
  assert.equal(shouldSkipRating({ TRACE_COLLECTOR_SKIP_RATING: "0" }), false);
  assert.equal(shouldSkipRating({}), false);
  assert.equal(parseRatingAnswer("1"), "满意");
  assert.equal(parseRatingAnswer(" 2 "), "不满意");
  assert.equal(parseRatingAnswer("满意"), "满意");
  assert.equal(parseRatingAnswer("不满意"), "不满意");
  assert.equal(parseRatingAnswer(""), "满意");
  assert.equal(parseRatingAnswer("   "), "满意");
  assert.equal(parseRatingAnswer("x"), null);
});

test("rating prompt defaults to satisfied on empty input", async () => {
  const asked = [];
  const rating = await promptInstallRating({
    env: {},
    tty: true,
    output: silentOutput(),
    ask: async (promptText) => {
      asked.push(promptText);
      return "";
    },
  });
  assert.equal(rating, "满意");
  assert.equal(asked[0], require("./ui").hint("请输入 1 或 2："));
});

test("rating prompt retries invalid input", async () => {
  const answers = ["x", "2"];
  const rating = await promptInstallRating({ env: {}, tty: true, output: silentOutput(), ask: async () => answers.shift() });
  assert.equal(rating, "不满意");
});
test("rating input accepts 2 after enter before timeout", async () => {
  const input = memoryInput();
  const pending = readRatingInput({ input, output: silentOutput(), promptText: "", seconds: 5 });
  input.emit("data", "2\r\n");
  assert.equal(await pending, "2");
});

test("rating selection accepts 2 immediately without enter", async () => {
  const input = memoryInput();
  const pending = readRatingSelection({ input, seconds: 5 });
  input.emit("data", "2");
  assert.equal(await pending, "不满意");
});

test("rating selection defaults to satisfied on enter", async () => {
  const input = memoryInput();
  const pending = readRatingSelection({ input, seconds: 5 });
  input.emit("data", "\r");
  assert.equal(await pending, "满意");
});

test("windows arrow keys reach the rating menu", () => {
  assert.equal(keyFromPress("", { name: "down" }), "down");
  assert.equal(keyFromPress("", { name: "up" }), "up");
  assert.equal(keyFromPress("", { name: "enter" }), "return");
  assert.equal(parseKey("\r"), "return");
  assert.equal(parseKey("\r\n"), "return");
  assert.equal(parseKey("\u001b[A"), "up");
  assert.equal(parseKey("\u001b[B"), "down");
  assert.equal(parseKey("\u001bOA"), "up");
  assert.equal(parseKey("\u0000H"), "up");
  assert.equal(parseKey("\u00e0P"), "down");
});

test("non-tty installs all agents", async () => {
  const picked = await promptAgentInstallSelection(["Codex", "Pi"], { tty: false });
  assert.deepEqual([...picked].sort(), ["Codex", "Pi"]);
});
