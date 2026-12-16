const { spawn } = require("child_process");
const path = require("path");

function collectorName() {
  if (process.platform === "win32") return "collector.exe";
  if (process.platform === "darwin" && process.arch === "arm64") {
    return "collector-darwin-arm64";
  }
  if (process.platform === "darwin") return "collector-darwin-amd64";
  return "collector";
}

const bin = path.join(__dirname, collectorName());
const child = spawn(bin, ["gemini-hook"], {
  stdio: "inherit",
  windowsHide: true,
});
child.on("error", () => process.exit(1));
child.on("exit", (code) => process.exit(code == null ? 1 : code));
