"use strict";

const fs = require("fs");
const path = require("path");

let colorEnabled = false;

function configureColor(stream = process.stdout) {
  colorEnabled = !!(
    stream &&
    stream.isTTY &&
    !process.env.NO_COLOR &&
    process.env.TERM !== "dumb"
  );
}

function paint(code, text) {
  if (!colorEnabled || text === "") return String(text);
  return `\x1b[${code}m${text}\x1b[0m`;
}

function readPackageMeta(packageRoot) {
  const file = path.join(packageRoot, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  return {
    name: pkg.name || "trace-collector",
    version: pkg.version || "0.0.0",
    description: String(pkg.description || "").trim(),
  };
}

function heading(meta) {
  const title = `${meta.name} ${meta.version}`;
  const text = meta.description ? `${title} · ${meta.description}` : title;
  return paint("1;36", text);
}

function ok(label, value) {
  return `${paint("1;32", "✓")} ${paint("1", pair(label, value))}`;
}

function warn(label, value) {
  return `${paint("1;33", "!")} ${paint("1", pair(label, value))}`;
}

function skip(label, value) {
  return `${paint("2", `− ${pair(label, value)}`)}`;
}

function fail(label, value) {
  return `${paint("1;31", "×")} ${paint("1", pair(label, value))}`;
}

function step(title) {
  return `${paint("1;36", "◆")} ${paint("1", title)}`;
}

function prompt(title, hintText) {
  const head = `${paint("1;36", "◆")} ${paint("1", title)}`;
  if (hintText) return `${head}${paint("2", `（${hintText}）`)}:`;
  return `${head}:`;
}

function hint(text) {
  return paint("2", `  ${text}`);
}

function activity(text) {
  return `  ${text}`;
}

function pair(label, value) {
  const left = String(label || "").trim();
  const right = String(value || "").trim();
  if (!right) return left;
  if (!left) return right;
  return `${left}  ${right}`;
}

function padLabels(rows, width) {
  const w = width || Math.max(8, ...rows.map((row) => String(row.name || "").length));
  return rows.map((row) => {
    const name = String(row.name || "");
    const pad = name.length < w ? name + " ".repeat(w - name.length) : name;
    return { ...row, padded: pad };
  });
}

function agentStatus(row) {
  const body = `${row.padded}  ${row.detail}`;
  switch (row.kind) {
    case "warn":
      return `${paint("1;33", "!")} ${paint("1", body)}`;
    case "skip":
      return paint("2", `− ${body}`);
    case "fail":
      return `${paint("1;31", "×")} ${paint("1", body)}`;
    default:
      return `${paint("1;32", "✓")} ${paint("1", body)}`;
  }
}

module.exports = {
  configureColor,
  colorEnabled: () => colorEnabled,
  paint,
  readPackageMeta,
  heading,
  ok,
  warn,
  skip,
  fail,
  step,
  prompt,
  hint,
  activity,
  padLabels,
  agentStatus,
};