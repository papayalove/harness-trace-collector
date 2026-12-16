import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, normalize, resolve } from "node:path"

const MAX_UP = 8
const DB = "openclaw-agent.sqlite"

export function collectorConfigFile(): string {
  const base = process.env.CODEX_COLLECTOR_DATA?.trim() || join(homedir(), ".trace-collector")
  return join(base, "config.json")
}

// Empty keeps the host default. A set path must be the OpenClaw state directory
// (the folder that directly contains agents/), a directory inside it, or the
// database file. A parent of that state directory is not searched.
export function configuredDir(key: string): string {
  try {
    const cfg = JSON.parse(readFileSync(collectorConfigFile(), "utf8")) as Record<string, unknown>
    const value = cfg[key]
    if (typeof value !== "string" || !value.trim()) return ""
    let path = value.trim()
    if (path === "~") path = homedir()
    else if (path.startsWith("~/") || path.startsWith("~\\")) path = join(homedir(), path.slice(2))
    return resolve(dirname(collectorConfigFile()), path)
  } catch {
    return ""
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function remember(found: string[], seen: Set<string>, file: string) {
  if (!isFile(file)) return
  const key = normalize(file).toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  found.push(file)
}

// Matches only the OpenClaw layout relative to this directory:
// state/agents/<id>/agent/openclaw-agent.sqlite, the agents directory,
// one agent directory, or the agent directory that holds the database.
function databasesAt(dir: string): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  remember(found, seen, join(dir, DB))
  remember(found, seen, join(dir, "agent", DB))
  let children: string[] = []
  try {
    children = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  } catch {
    children = []
  }
  for (const name of children) remember(found, seen, join(dir, name, "agent", DB))
  let agents: string[] = []
  try {
    agents = readdirSync(join(dir, "agents"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  } catch {
    agents = []
  }
  for (const name of agents) remember(found, seen, join(dir, "agents", name, "agent", DB))
  return found
}

export function findOpenClawDatabases(start: string): string[] {
  if (!start || !existsSync(start)) return []
  if (statSync(start).isFile()) return basename(start).toLowerCase() === DB ? [start] : []
  const here = databasesAt(start)
  if (here.length > 0) return here
  let dir = start
  for (let i = 0; i < MAX_UP; i++) {
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
    const found = databasesAt(dir)
    if (found.length > 0) return found
  }
  return []
}

export function preferAgent(files: string[], agentId: string): string[] {
  const rank = (file: string) => {
    const parts = normalize(file).split(/[\\/]/)
    const index = parts.findLastIndex((part) => part.toLowerCase() === "agents")
    const name = index >= 0 ? parts[index + 1] || "" : ""
    if (agentId && name.toLowerCase() === agentId.toLowerCase()) return 0
    if (name.toLowerCase() === "main") return 1
    return 2
  }
  return [...files].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}
