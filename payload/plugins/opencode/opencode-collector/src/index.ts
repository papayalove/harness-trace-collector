import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { writeFile, rm } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { configuredDir, findOpenCodeDatabase } from "./trajectory-dir.ts"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const bin = join(root, "bin", process.platform === "win32" ? "collector.exe" : "collector")

const directories = new Map<string, string>()
const lastStop = new Map<string, number>()

type EventRecord = {
  type?: string
  properties?: Record<string, unknown>
  data?: Record<string, unknown>
  location?: unknown
}

type SessionClient = {
  session?: {
    context?: (input: { sessionID: string }) => Promise<unknown>
    messages?: (input: { sessionID: string }) => Promise<unknown>
  }
}

type SqlDatabase = {
  prepare?: (sql: string) => { all: (...args: unknown[]) => Record<string, unknown>[] }
  query?: (sql: string) => { all: (...args: unknown[]) => Record<string, unknown>[] }
  close: () => void
}

function fields(event: EventRecord): Record<string, unknown> {
  return event.properties ?? event.data ?? {}
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function sessionID(event: EventRecord): string {
  const props = fields(event)
  const info = props.info
  const infoID = info && typeof info === "object" ? text((info as { id?: unknown }).id) : ""
  return text(props.sessionID) || text(props.session_id) || infoID
}

function directoryOf(props: Record<string, unknown>): string {
  if (typeof props.directory === "string") return props.directory
  const location = props.location
  if (typeof location === "string") return location
  if (location && typeof location === "object") {
    const directory = (location as { directory?: unknown }).directory
    if (typeof directory === "string") return directory
  }
  return ""
}

function modelName(props: Record<string, unknown>): string {
  const model = props.model
  if (typeof model === "string") return model
  if (model && typeof model === "object") {
    const record = model as { providerID?: unknown; id?: unknown }
    return [record.providerID, record.id].filter((part) => typeof part === "string").join("/")
  }
  return ""
}

function idle(event: EventRecord): boolean {
  if (event.type === "session.idle") return true
  if (event.type !== "session.status") return false
  const status = fields(event).status
  if (status === "idle") return true
  return !!status && typeof status === "object" && (status as { type?: unknown }).type === "idle"
}

function deliver(body: Record<string, string>, transcript: string) {
  const child = spawn(bin, ["opencode-hook"], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true })
  child.stdin?.end(JSON.stringify(body))
  child.once("close", () => {
    if (transcript) void rm(transcript, { force: true })
  })
}

function messageList(result: unknown): unknown[] {
  if (Array.isArray(result)) return result
  if (!result || typeof result !== "object") return []
  const record = result as { data?: unknown; messages?: unknown; info?: unknown; parts?: unknown }
  if (Array.isArray(record.data)) return record.data
  if (Array.isArray(record.messages)) return record.messages
  if (record.data && typeof record.data === "object") {
    const nested = (record.data as { messages?: unknown }).messages
    if (Array.isArray(nested)) return nested
  }
  if (record.info || record.parts) return [result]
  return []
}

async function writeTranscript(session: string, list: unknown[]) {
  if (list.length === 0) return ""
  const file = join(tmpdir(), `opencode-${session}-${Date.now()}.jsonl`)
  await writeFile(file, list.map((message) => JSON.stringify(message)).join("\n") + "\n")
  return file
}

function opencodeDatabase(): string {
  const custom = configuredDir("opencodeTrajectoryDir")
  if (custom) return findOpenCodeDatabase(custom)
  const candidates = [
    process.env.XDG_DATA_HOME ? join(process.env.XDG_DATA_HOME, "opencode", "opencode.db") : "",
    join(homedir(), ".local", "share", "opencode", "opencode.db"),
  ].filter(Boolean)
  return candidates.find((file) => existsSync(file)) || ""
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

function parsed(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object") return value as Record<string, unknown>
  if (typeof value !== "string" || !value) return {}
  try {
    const body = JSON.parse(value) as unknown
    return body && typeof body === "object" ? body as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

// OpenCode does not put a transcript path on the session event. The text lives
// in its local database, split across message and part rows.
async function databaseTranscript(session: string) {
  const dbPath = opencodeDatabase()
  if (!dbPath) return ""
  try {
    const messages = await queryRows(dbPath, "SELECT id, data FROM message WHERE session_id = ? ORDER BY time_created", session)
    if (messages.length === 0) return ""
    const parts = await queryRows(dbPath, "SELECT message_id, data FROM part WHERE session_id = ? ORDER BY time_created", session)
    const grouped = new Map<string, unknown[]>()
    for (const part of parts) {
      const id = String(part.message_id ?? "")
      const list = grouped.get(id) ?? []
      list.push(parsed(part.data))
      grouped.set(id, list)
    }
    const lines = messages.map((row) => ({ id: row.id, ...parsed(row.data), parts: grouped.get(String(row.id ?? "")) ?? [] }))
    return await writeTranscript(session, lines)
  } catch {
    return ""
  }
}

async function transcriptPath(client: SessionClient | undefined, session: string) {
  if (!session) return ""
  const calls: Array<() => Promise<unknown>> = []
  if (client?.session?.context) calls.push(() => client.session!.context!({ sessionID: session }))
  if (client?.session?.messages) calls.push(() => client.session!.messages!({ sessionID: session }))
  for (const call of calls) {
    try {
      const file = await writeTranscript(session, messageList(await call()))
      if (file) return file
    } catch {
      // An empty client response still leaves the local database.
    }
  }
  return databaseTranscript(session)
}

function watch(fallback: string, client: SessionClient | undefined) {
  return async (current: EventRecord) => {
    const props = fields(current)
    const session = sessionID(current)
    const directory = directoryOf(props) || directoryOf({ location: current.location }) || directories.get(session) || fallback
    if (session && directory) directories.set(session, directory)
    let hook = ""
    if (current.type === "session.created") hook = "SessionStart"
    else if (current.type === "session.deleted") hook = "SessionEnd"
    else if (current.type === "session.execution.interrupted" || idle(current)) {
      const now = Date.now()
      if (now - (lastStop.get(session) ?? 0) < 2000) return
      lastStop.set(session, now)
      hook = "Stop"
    }
    if (!hook || !directory) return
    const transcript = hook === "SessionStart" ? "" : await transcriptPath(client, session)
    deliver(
      {
        hook_event_name: hook,
        session_id: session,
        cwd: directory,
        transcript_path: transcript,
        model: modelName(props),
        host: "opencode",
      },
      transcript,
    )
    if (current.type === "session.deleted") directories.delete(session)
  }
}

const plugin = {
  id: "opencode-collector",
  setup(ctx: SessionClient & { location?: { project?: { directory?: string }; directory?: string }; event: { subscribe: (input: { signal: AbortSignal; types: string[] }) => AsyncIterable<EventRecord> } }) {
    const fallback = ctx.location?.project?.directory || ctx.location?.directory || ""
    const handle = watch(fallback, ctx)
    const controller = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({
        signal: controller.signal,
        types: ["session.created", "session.idle", "session.deleted", "session.status", "session.execution.interrupted"],
      })) {
        await handle(event)
      }
    })()
    return () => controller.abort()
  },
  // OpenCode 1.18.29+ calls server() and ignores setup().
  async server(input: SessionClient & { directory?: string }) {
    const handle = watch(input.directory || "", input)
    return {
      event: async ({ event }: { event: EventRecord }) => {
        await handle(event)
      },
    }
  },
}

export default plugin
