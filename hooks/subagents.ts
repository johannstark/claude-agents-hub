import type { Group, PetState } from './types'
import { prettyModel } from './meta'

export type SubStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'

/** The fields of the engine's AgentInfo this module reads (it has more). */
export type SubInfo = {
  id: string
  description: string
  type: string
  status: SubStatus
  startTime: number
  tokenCount: number
  model?: string
  effort?: string | number
  name?: string
  label?: string
}

export type Activity = { at: number; tool: string; text: string }

export type SubAgent = {
  id: string
  name: string
  type: string
  status: SubStatus
  model: string | null
  effort: string | null
  startMs: number
  endMs: number | null
  tokens: number
  activity: Activity[]
  result: 'completed' | 'failed' | 'stopped' | null
}

const DEFAULT_MAX_ACTIVITY = 40
const DEFAULT_LIVE_LINES = 32
const MAX_ACTIVITY_LEN = 80

const STATUS_WORDS: Record<SubStatus, string> = {
  pending: 'starting',
  running: 'working',
  waiting: 'waiting for you',
  idle: 'idle',
  completed: 'done',
  failed: 'failed',
  killed: 'stopped',
}

function isTerminal(status: SubStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'killed'
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function normalizeEffort(value: string | number | undefined): string | null {
  if (typeof value === 'string') return nonEmptyString(value)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function toSingleLine(raw: string): string {
  return raw
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function clampLine(raw: string, maxLen = MAX_ACTIVITY_LEN): string {
  const clean = toSingleLine(raw)
  if (clean.length <= maxLen) return clean
  if (maxLen <= 1) return '…'
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`
}

function readStringField(
  input: Readonly<Record<string, unknown>>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    try {
      const value = input[key]
      if (typeof value === 'string') {
        const clean = toSingleLine(value)
        if (clean.length > 0) return clean
      }
    } catch {
      // Ignore getters that throw on odd input.
    }
  }
  return null
}

function pathBasename(rawPath: string): string | null {
  let s = toSingleLine(rawPath)
  if (!s) return null
  while (s.length > 1 && (s.endsWith('/') || s.endsWith('\\'))) {
    s = s.slice(0, -1)
  }
  const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'))
  const base = slash >= 0 ? s.slice(slash + 1) : s
  return base.length > 0 ? base : s
}

function urlHost(rawUrl: string): string | null {
  const clean = toSingleLine(rawUrl)
  if (!clean) return null
  try {
    const parsed = new URL(clean)
    if (parsed.hostname) return parsed.hostname
  } catch {
    // Try assuming https:// when scheme is omitted.
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean)) {
      try {
        const parsed = new URL(`https://${clean}`)
        if (parsed.hostname) return parsed.hostname
      } catch {
        // Fall through to raw string.
      }
    }
  }
  return clean
}

function formatLocalTime(ms: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '--:--:--'
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return '--:--:--'
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

/** New or updated record from a list entry. Keeps prev.activity/result; sets endMs once the status is
 *  completed/failed/killed (keeps an earlier endMs). name: info.name || info.description || info.type. */
export function subFromInfo(info: SubInfo, prev: SubAgent | undefined, now: number): SubAgent {
  const name =
    nonEmptyString(info.name) ??
    nonEmptyString(info.description) ??
    nonEmptyString(info.type) ??
    prev?.name ??
    info.id

  const model = nonEmptyString(info.model) ?? prev?.model ?? null
  const effort = normalizeEffort(info.effort) ?? prev?.effort ?? null
  const startMs = Number.isFinite(info.startTime) ? info.startTime : (prev?.startMs ?? now)
  const endMs = isTerminal(info.status) ? (prev?.endMs ?? now) : null
  const tokens =
    typeof info.tokenCount === 'number' && Number.isFinite(info.tokenCount) && info.tokenCount >= 0
      ? info.tokenCount
      : (prev?.tokens ?? 0)

  return {
    id: info.id,
    name,
    type: info.type,
    status: info.status,
    model,
    effort,
    startMs,
    endMs,
    tokens,
    activity: prev ? [...prev.activity] : [],
    result: prev ? prev.result : null,
  }
}

/** A record for a spawn seen before the list has it: status 'running', tokens 0, activity []. */
export function subFromSpawn(
  id: string,
  description: string,
  type: string,
  model: string | null,
  now: number,
): SubAgent {
  return {
    id,
    name: nonEmptyString(description) ?? nonEmptyString(type) ?? id,
    type,
    status: 'running',
    model: nonEmptyString(model),
    effort: null,
    startMs: now,
    endMs: null,
    tokens: 0,
    activity: [],
    result: null,
  }
}

/** Applies an agent.report: result + endMs (+ status: completed->'completed', failed->'failed', stopped->'killed'). */
export function subReported(
  s: SubAgent,
  status: 'completed' | 'failed' | 'stopped',
  now: number,
): SubAgent {
  const nextStatus: SubStatus = status === 'stopped' ? 'killed' : status
  return {
    ...s,
    status: nextStatus,
    result: status,
    endMs: s.endMs ?? now,
    activity: [...s.activity],
  }
}

/** pending/running -> 'working'; waiting -> 'needs-you'; idle -> 'ready'; completed/failed/killed -> 'finished'. */
export function subGroup(s: SubAgent): Group {
  switch (s.status) {
    case 'pending':
    case 'running':
      return 'working'
    case 'waiting':
      return 'needs-you'
    case 'idle':
      return 'ready'
    case 'completed':
    case 'failed':
    case 'killed':
      return 'finished'
  }
}

/** For the pet and the band: working | needs-you | done (finished and not yet seen) | idle | error (failed/killed) | finished. */
export function subPetState(s: SubAgent, seen: boolean): PetState {
  switch (s.status) {
    case 'pending':
    case 'running':
      return 'working'
    case 'waiting':
      return 'needs-you'
    case 'idle':
      return 'idle'
    case 'failed':
    case 'killed':
      return 'error'
    case 'completed':
      return seen ? 'finished' : 'done'
  }
}

/** One short line for a tool call: 'Bash · bun test src/', 'Read · register.tsx' (basename), 'Edit · band.ts',
 *  'Write · notes.md', 'Grep · "pattern"', 'Glob · "**\/*.ts"', 'WebFetch · example.com', 'WebSearch · "query"',
 *  'Agent · <description>', 'mcp__server__tool' -> 'server · tool', anything else -> the tool name. One line,
 *  no newlines, at most 80 chars with an ellipsis. Never throw on odd input. */
export function activityText(tool: string, input: Readonly<Record<string, unknown>>): string {
  const toolName = typeof tool === 'string' ? toSingleLine(tool) : ''
  if (!toolName) return ''

  const rec: Readonly<Record<string, unknown>> =
    input !== null && typeof input === 'object' ? input : {}

  let line = toolName

  if (toolName === 'Bash') {
    const cmd = readStringField(rec, 'command', 'description')
    if (cmd) line = `Bash · ${cmd}`
  } else if (toolName === 'Read' || toolName === 'Edit' || toolName === 'Write') {
    const rawPath = readStringField(rec, 'file_path', 'path')
    const base = rawPath ? pathBasename(rawPath) : null
    if (base) line = `${toolName} · ${base}`
  } else if (toolName === 'Grep' || toolName === 'Glob') {
    const pattern = readStringField(rec, 'pattern')
    if (pattern) line = `${toolName} · "${pattern}"`
  } else if (toolName === 'WebFetch') {
    const rawUrl = readStringField(rec, 'url')
    const host = rawUrl ? urlHost(rawUrl) : null
    if (host) line = `WebFetch · ${host}`
  } else if (toolName === 'WebSearch') {
    const query = readStringField(rec, 'query')
    if (query) line = `WebSearch · "${query}"`
  } else if (toolName === 'Agent') {
    const desc = readStringField(rec, 'description', 'prompt')
    if (desc) line = `Agent · ${desc}`
  } else if (toolName.startsWith('mcp__')) {
    const rest = toolName.slice('mcp__'.length)
    const sep = rest.indexOf('__')
    if (sep > 0 && sep + 2 < rest.length) {
      const server = rest.slice(0, sep)
      const mcpTool = rest.slice(sep + 2)
      line = `${server} · ${mcpTool}`
    }
  }

  return clampLine(line, MAX_ACTIVITY_LEN)
}

/** Appends, keeping the newest `max` (default 40). Pure. */
export function pushActivity(
  list: readonly Activity[],
  a: Activity,
  max = DEFAULT_MAX_ACTIVITY,
): Activity[] {
  const limit =
    typeof max === 'number' && Number.isFinite(max) ? Math.floor(max) : DEFAULT_MAX_ACTIVITY
  if (limit <= 0) return []
  const next = [...list, a]
  return next.length > limit ? next.slice(-limit) : next
}

/** The newest activity's text, else the status in words ('starting', 'waiting for you', 'done', ...). */
export function subStatusLine(s: SubAgent): string {
  for (let i = s.activity.length - 1; i >= 0; i -= 1) {
    const item = s.activity[i]
    if (item && typeof item.text === 'string' && item.text.trim().length > 0) {
      return toSingleLine(item.text)
    }
  }
  return STATUS_WORDS[s.status] ?? s.status
}

/** 'Opus 5.5 · high · Explore': known parts only (prettyModel for the model). */
export function subMetaLine(s: SubAgent): string {
  const parts: string[] = []
  const model = nonEmptyString(s.model)
  if (model) {
    const pretty = prettyModel(model)
    if (pretty) parts.push(pretty)
  }
  const effort = nonEmptyString(s.effort)
  if (effort) parts.push(effort)
  const type = nonEmptyString(s.type)
  if (type) parts.push(type)
  return parts.join(' · ')
}

/** 950 -> '950 tokens', 12345 -> '12.3k tokens', 1250000 -> '1.25M tokens'. */
export function formatTokens(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '0 tokens'
  const count = Math.round(n)
  if (count < 1_000) return `${count} tokens`
  if (count < 999_950) return `${(count / 1_000).toFixed(1)}k tokens`
  return `${(count / 1_000_000).toFixed(2)}M tokens`
}

/** The Live panel text: newest last, one line each: 'HH:MM:SS  <text>' (local time), at most `lines` (default 32);
 *  'No tool calls yet' when empty. */
export function liveLog(s: SubAgent, lines = DEFAULT_LIVE_LINES): string {
  if (s.activity.length === 0) return 'No tool calls yet'
  const limit =
    typeof lines === 'number' && Number.isFinite(lines) ? Math.floor(lines) : DEFAULT_LIVE_LINES
  if (limit <= 0) return ''
  const slice = s.activity.length > limit ? s.activity.slice(-limit) : s.activity
  return slice.map((a) => `${formatLocalTime(a.at)}  ${toSingleLine(a.text)}`).join('\n')
}
