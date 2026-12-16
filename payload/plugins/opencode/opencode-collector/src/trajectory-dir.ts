import { existsSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"

const MAX_UP = 8

export function collectorConfigFile(): string {
  const base = process.env.CODEX_COLLECTOR_DATA?.trim() || join(homedir(), ".trace-collector")
  return join(base, "config.json")
}

// Empty keeps the host default. A set path must be the OpenCode data directory
// (the folder that directly contains opencode.db), a directory inside it, or
// the database file. A parent such as ~/.local/share is not searched.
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

export function findOpenCodeDatabase(start: string): string {
  if (!start || !existsSync(start)) return ""
  if (statSync(start).isFile()) return basename(start).toLowerCase() === "opencode.db" ? start : ""
  const direct = join(start, "opencode.db")
  if (isFile(direct)) return direct
  let dir = start
  for (let i = 0; i < MAX_UP; i++) {
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
    const candidate = join(dir, "opencode.db")
    if (isFile(candidate)) return candidate
  }
  return ""
}
