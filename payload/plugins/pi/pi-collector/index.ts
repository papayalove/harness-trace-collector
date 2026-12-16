import { spawn } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(import.meta.url))

function collectorName(): string {
  if (process.platform === "win32") return "collector.exe"
  if (process.platform === "darwin" && process.arch === "arm64") return "collector-darwin-arm64"
  if (process.platform === "darwin") return "collector-darwin-amd64"
  return "collector"
}

const bin = join(root, "bin", collectorName())

type ModelRef = { provider?: unknown; id?: unknown; modelId?: unknown }

type SessionManager = {
  getSessionId?: () => string | undefined
  getSessionFile?: () => string | undefined
}

type PiContext = {
  cwd?: string
  model?: ModelRef | string
  sessionManager?: SessionManager
}

type PiApi = {
  on: (name: string, handler: (event: unknown, ctx: PiContext) => unknown) => void
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function modelName(model: PiContext["model"]): string {
  if (typeof model === "string") return model
  if (!model) return ""
  const id = text(model.id) || text(model.modelId)
  return [text(model.provider), id].filter(Boolean).join("/")
}

function deliver(body: Record<string, string>): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(bin, ["pi-hook"], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true })
    child.stdin?.end(JSON.stringify(body))
    child.once("close", () => resolve())
    child.once("error", () => resolve())
  })
}

function payload(hook: string, ctx: PiContext): Record<string, string> {
  return {
    hook_event_name: hook,
    session_id: ctx.sessionManager?.getSessionId?.() || "",
    cwd: ctx.cwd || "",
    transcript_path: ctx.sessionManager?.getSessionFile?.() || "",
    model: modelName(ctx.model),
    host: "pi",
  }
}

export default function (pi: PiApi) {
  pi.on("session_start", async (_event, ctx) => {
    await deliver(payload("SessionStart", ctx))
  })
  pi.on("agent_settled", async (_event, ctx) => {
    await deliver(payload("Stop", ctx))
  })
  pi.on("session_shutdown", async (_event, ctx) => {
    await deliver(payload("SessionEnd", ctx))
  })
}
