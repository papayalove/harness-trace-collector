"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  agentsFromEnv,
  createPickerState,
  applyPickerKey,
  applyRatingKey,
  promptAgentInstallSelection,
} = require("./prompt-agents");

test("env list selects agent names", () => {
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
  assert.equal(applyRatingKey(1, "return").value, "不满意");
  assert.equal(applyRatingKey(0, "return").value, "满意");
});

test("non-tty installs all agents", async () => {
  const picked = await promptAgentInstallSelection(["Codex", "Pi"], { tty: false });
  assert.deepEqual([...picked].sort(), ["Codex", "Pi"]);
});