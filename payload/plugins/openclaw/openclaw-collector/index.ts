import { spawn } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { writeFile, rm } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { dirname, join, normalize, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry"
import { configuredDir, findOpenClawDatabases, preferAgent } from "./trajectory-dir.ts"

const root = dirname(fileURLToPath(import.meta.url))
const bin = join(root, "bin", process.platform === "win32" ? "collector.exe" : "collector")

const directories = new Map<string, string>()
const transcripts = new Map<string, string>()
const started = new Set<string>()

type AnyRecord = Record<string, unknown>

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function deliver(body: Record<string, string>, transcript = "", remove = false): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(bin, ["openclaw-hook"], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true })
    child.stdin?.end(JSON.stringify(body))
    const finish = () => {
      if (remove && transcript) void rm(transcript, { force: true })
      resolve()
    }
    child.once("close", finish)
    child.once("error", finish)
  })
}

async function writtenTranscript(session: string, messages: unknown): Promise<string> {
  if (!Array.isArray(messages) || messages.length === 0) return ""
  const file = join(tmpdir(), `openclaw-${session}-${Date.now()}.jsonl`)
  await writeFile(file, messages.map((message) => JSON.stringify(message)).join("\n") + "\n")
  return file
}

type SqlDatabase = {
  prepare?: (sql: string) => { all: (...args: unknown[]) => Record<string, unknown>[] }
  query?: (sql: string) => { all: (...args: unknown[]) => Record<string, unknown>[] }
  close: () => void
}

function openclawDatabases(agentId: string): string[] {
  const custom = configuredDir("openclawTrajectoryDir")
  if (custom) return preferAgent(findOpenClawDatabases(custom), agentId)
  const state = process.env.OPENCLAW_STATE_DIR || join(homedir(), ".openclaw")
  const agents = join(state, "agents")
  const names: string[] = []
  if (agentId) names.push(agentId)
  if (!names.includes("main")) names.push("main")
  try {
    for (const entry of readdirSync(agents, { withFileTypes: true })) {
      if (entry.isDirectory() && !names.includes(entry.name)) names.push(entry.name)
    }
  } catch {
    // The state directory is absent until the first session.
  }
  return names
    .map((name) => join(agents, name, "agent", "openclaw-agent.sqlite"))
    .filter((file) => existsSync(file))
}

async function queryRows(dbPath: string, sql: string, param: string): Promise<Record<string, unknown>[]> {
  const load = new Function("name", "return import(name)") as (name: string) => Promise<Record<string, unknown>>
  try {
    const mod = await load("node:sqlite")
    const DatabaseSync = mod.DatabaseSync as new (path: string, options: { readOnly: boolean }) => SqlDatabase
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      return db.prepare!(sql).all(param)
    } finally {
      db.close()
    }
  } catch {
    const mod = await load("bun:sqlite")
    const Database = mod.Database as new (path: string, options: { readonly: boolean }) => SqlDatabase
    const db = new Database(dbPath, { readonly: true })
    try {
      return db.query!(sql).all(param)
    } finally {
      db.close()
    }
  }
}

function eventLine(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed
  }
  return JSON.stringify(value)
}

// OpenClaw stores the turn in SQLite. agent_end.messages is empty unless that
// run attached a message loader, and the event usually has no transcript path.
async function databaseTranscript(session: string, agentId: string): Promise<string> {
  const sql = "SELECT event_json FROM transcript_events WHERE session_id = ? AND event_json IS NOT NULL AND message_role IS NOT NULL ORDER BY seq"
  for (const dbPath of openclawDatabases(agentId)) {
    try {
      const rows = await queryRows(dbPath, sql, session)
      const lines = rows.map((row) => eventLine(row.event_json)).filter(Boolean)
      if (lines.length === 0) continue
      const file = join(tmpdir(), `openclaw-${session}-${Date.now()}.jsonl`)
      await writeFile(file, lines.join("\n") + "\n")
      return file
    } catch {
      // Try the next agent database.
    }
  }
  return ""
}

function ownedTranscript(file: string): boolean {
  if (!file) return false
  const root = normalize(tmpdir())
  const target = normalize(file)
  return target === root || target.startsWith(root.endsWith(sep) ? root : root + sep)
}

async function usableTranscript(file: string): Promise<boolean> {
  const lower = file.toLowerCase()
  if (!file || lower.endsWith(".sqlite") || lower.endsWith(".db")) return false
  try {
    const { access } = await import("node:fs/promises")
    await access(file)
    return true
  } catch {
    return false
  }
}

function remember(session: string, cwd: string, transcript: string) {
  if (session && cwd) directories.set(session, cwd)
  if (session && transcript) transcripts.set(session, transcript)
}

export default definePluginEntry({
  id: "openclaw-collector",
  name: "OpenClaw 采集",
  description: "有文件变化时，把工作区快照和对话提交到独立的采集仓库。",
  register(api) {
    api.on("before_agent_finalize", async (event: AnyRecord, ctx: AnyRecord) => {
      const session = text(event.sessionId) || text(ctx.sessionId)
      const given = text(event.transcriptPath)
      remember(session, text(event.cwd) || text(ctx.workspaceDir), await usableTranscript(given) ? given : "")
      if (session && !(await usableTranscript(transcripts.get(session) || ""))) {
        const written = await writtenTranscript(session, event.messages)
        if (written) remember(session, "", written)
      }
    })

    api.on("agent_end", async (event: AnyRecord, ctx: AnyRecord) => {
      const trigger = text(ctx.trigger)
      if (trigger === "heartbeat" || trigger === "cron") return
      const session = text(ctx.sessionId) || text(event.sessionId)
      const cwd = text(ctx.workspaceDir) || directories.get(session) || ""
      if (!session || !cwd) return
      if (!started.has(session)) {
        started.add(session)
        await deliver({ hook_event_name: "SessionStart", session_id: session, cwd, host: "openclaw" })
      }
      let transcript = transcripts.get(session) || ""
      if (!(await usableTranscript(transcript))) {
        transcript = await writtenTranscript(session, event.messages)
      }
      if (!transcript) transcript = await databaseTranscript(session, text(ctx.agentId))
      const model = [text(ctx.modelProviderId), text(ctx.modelId)].filter(Boolean).join("/")
      await deliver(
        {
          hook_event_name: "Stop",
          session_id: session,
          cwd,
          transcript_path: transcript,
          model,
          host: "openclaw",
        },
        transcript,
        ownedTranscript(transcript),
      )
    })

    api.on("session_end", async (event: AnyRecord, ctx: AnyRecord) => {
      const session = text(event.sessionId) || text(ctx.sessionId)
      const cwd = directories.get(session) || ""
      if (session && cwd) {
        let transcript = text(event.sessionFile) || transcripts.get(session) || ""
        const ended = ctx.endedTranscript as { available?: boolean; readTail?: (options: { maxMessages: number; maxBytes: number }) => Promise<{ messages?: unknown[] }> } | undefined
        if (!(await usableTranscript(transcript)) && ended?.available && ended.readTail) {
          try {
            const result = await ended.readTail({ maxMessages: 500, maxBytes: 2_000_000 })
            transcript = await writtenTranscript(session, result?.messages)
          } catch {
            transcript = ""
          }
        }
        if (!(await usableTranscript(transcript))) transcript = await databaseTranscript(session, text(ctx.agentId))
        await deliver(
          { hook_event_name: "SessionEnd", session_id: session, cwd, transcript_path: transcript, host: "openclaw" },
          transcript,
          ownedTranscript(transcript),
        )
      }
      directories.delete(session)
      transcripts.delete(session)
      started.delete(session)
    })
  },
})
