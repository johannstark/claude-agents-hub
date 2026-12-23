import { GROUP_ORDER } from './types'
import type {
  Agent,
  AgentKind,
  Fleet,
  Group,
  HcStatus,
  PetState,
  Summary,
  Transition,
} from './types'

const CLAUDE_NAMES = new Set(['claude', 'claude-code'])
const GEMINI_NAMES = new Set(['antigravity', 'agy', 'gemini'])
const AGENT_NAMES = new Set([
  'claude',
  'claude-code',
  'agy',
  'antigravity',
  'gemini',
  'codex',
  'opencode',
  'pi',
  'cursor-agent',
])

const SHELL_WRAPPERS = new Set([
  'env',
  'nohup',
  'time',
  'command',
  'exec',
  'if',
  'then',
  'else',
  'elif',
  'do',
  '!',
])

type PlainRecord = Record<string, unknown>

function isRecord(value: unknown): value is PlainRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const out: string[] = []
  for (const item of value) {
    if (typeof item === 'string') out.push(item)
  }
  return out
}

function copyLabels(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string') out[k] = v
  }
  return out
}

function toStatus(raw: unknown): HcStatus | null {
  if (!isRecord(raw) || typeof raw.state !== 'string') return null
  const status: HcStatus = { state: raw.state }
  if (typeof raw.app === 'string') status.app = raw.app
  if (typeof raw.kind === 'string') status.kind = raw.kind
  if (typeof raw.msg === 'string') status.msg = raw.msg
  return status
}

function normalizeTokenName(raw: string | null | undefined): string {
  if (!raw) return ''
  let s = raw.trim()
  if (!s) return ''
  while (s.endsWith('/') || s.endsWith('\\')) {
    s = s.slice(0, -1)
  }
  const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'))
  const base = (slash >= 0 ? s.slice(slash + 1) : s).toLowerCase()
  return base.endsWith('.exe') ? base.slice(0, -4) : base
}

function mergeUnknownData(existing: Agent, data: PlainRecord): Agent {
  let name = existing.name
  if ('name' in data) {
    name = data.name === null ? null : (nonEmptyString(data.name) ?? existing.name)
  }

  const nextArgv = 'argv' in data ? stringArray(data.argv) : null
  const argv = nextArgv ?? existing.argv

  const cwd = typeof data.cwd === 'string' ? data.cwd : existing.cwd

  let program = existing.program
  if ('program' in data) {
    program = data.program === null ? null : (nonEmptyString(data.program) ?? existing.program)
  } else if ('foreground' in data) {
    if (data.foreground === null) {
      program = null
    } else if (isRecord(data.foreground) && typeof data.foreground.name === 'string') {
      program = nonEmptyString(data.foreground.name)
    }
  }

  const state = nonEmptyString(data.state) ?? existing.state

  let status = existing.status
  if ('status' in data) {
    status = data.status === null ? null : (toStatus(data.status) ?? existing.status)
  }

  let statusMs = existing.statusMs
  if ('status_ms' in data) {
    statusMs = data.status_ms === null ? null : (finiteNumber(data.status_ms) ?? existing.statusMs)
  } else if ('statusMs' in data) {
    statusMs = data.statusMs === null ? null : (finiteNumber(data.statusMs) ?? existing.statusMs)
  }

  const turn = finiteNumber(data.turn) ?? existing.turn

  const createdMs =
    finiteNumber(data.created_ms) ?? finiteNumber(data.createdMs) ?? existing.createdMs

  let finishedMs = existing.finishedMs
  if ('finished_ms' in data) {
    finishedMs =
      data.finished_ms === null ? null : (finiteNumber(data.finished_ms) ?? existing.finishedMs)
  } else if ('finishedMs' in data) {
    finishedMs =
      data.finishedMs === null ? null : (finiteNumber(data.finishedMs) ?? existing.finishedMs)
  }

  let exitCode = existing.exitCode
  if ('exit_code' in data) {
    exitCode = data.exit_code === null ? null : (finiteNumber(data.exit_code) ?? existing.exitCode)
  } else if ('exitCode' in data) {
    exitCode = data.exitCode === null ? null : (finiteNumber(data.exitCode) ?? existing.exitCode)
  }

  const { signal, exitReason } = exitInfo(data, existing)

  const nextLabels = 'labels' in data ? copyLabels(data.labels) : null
  const labels = nextLabels ?? existing.labels

  let parent = existing.parent
  if ('parent' in data) {
    parent = data.parent === null ? null : (nonEmptyString(data.parent) ?? existing.parent)
  }

  const kind = kindOf({ status, program, argv })

  return {
    address: existing.address,
    name,
    argv,
    cwd,
    program,
    kind,
    state,
    status,
    statusMs,
    turn,
    createdMs,
    finishedMs,
    exitCode,
    signal,
    exitReason,
    labels,
    parent,
  }
}

/** The signal and reason of an exit, kept from before when the event does not carry them. */
function exitInfo(data: Record<string, unknown>, existing: Agent): Pick<Agent, 'signal' | 'exitReason'> {
  return {
    signal: 'signal' in data ? finiteNumber(data.signal) : existing.signal,
    exitReason: 'reason' in data ? nonEmptyString(data.reason) : existing.exitReason,
  }
}

export function emptyFleet(): Fleet {
  return {
    seq: -1,
    isSynced: false,
    agents: {},
  }
}

/** Normalise one terminal object from Herdr (snapshot entry or `created` data). */
export function toAgent(raw: unknown): Agent | null {
  if (!isRecord(raw)) return null
  const address = nonEmptyString(raw.address)
  if (!address) return null

  const fg = isRecord(raw.foreground) ? raw.foreground : null
  const argv = stringArray(raw.argv) ?? (fg ? stringArray(fg.argv) : null) ?? []
  const cwd =
    typeof raw.cwd === 'string'
      ? raw.cwd
      : fg && typeof fg.cwd === 'string'
        ? fg.cwd
        : ''
  const program =
    (fg ? nonEmptyString(fg.name) : null) ?? nonEmptyString(raw.program) ?? null

  const status = toStatus(raw.status)
  const statusMs = finiteNumber(raw.status_ms) ?? finiteNumber(raw.statusMs)
  const turn = finiteNumber(raw.turn) ?? 0
  const createdMs = finiteNumber(raw.created_ms) ?? finiteNumber(raw.createdMs) ?? 0
  const finishedMs = finiteNumber(raw.finished_ms) ?? finiteNumber(raw.finishedMs)
  const exitCode = finiteNumber(raw.exit_code) ?? finiteNumber(raw.exitCode)
  const signal = finiteNumber(raw.signal)
  const exitReason = nonEmptyString(raw.reason)
  const labels = copyLabels(raw.labels) ?? {}
  const name = nonEmptyString(raw.name)
  const parent = nonEmptyString(raw.parent)
  const state = nonEmptyString(raw.state) ?? 'live'
  const kind = kindOf({ status, program, argv })

  return {
    address,
    name,
    argv,
    cwd,
    program,
    kind,
    state,
    status,
    statusMs,
    turn,
    createdMs,
    finishedMs,
    exitCode,
    signal,
    exitReason,
    labels,
    parent,
  }
}

function applySnapshot(seq: number, terminals: unknown[]): Fleet {
  const agents: Record<string, Agent> = {}
  for (const raw of terminals) {
    const agent = toAgent(raw)
    if (agent) agents[agent.address] = agent
  }
  return {
    seq,
    isSynced: true,
    agents,
  }
}

/** Apply one line of `hc events --json` output. Pure: returns a NEW Fleet, never mutates. Junk lines -> same fleet.
 *  Line kinds: the first line is a snapshot `{seq, terminals:[...]}` (replaces everything, sets isSynced);
 *  later lines are JSON-RPC `{"method":"event","params":{type, terminal, seq, data}}`.
 *  Known types: created (data = full terminal), foreground ({argv,cwd,name,pid}), status ({status,status_ms,...}),
 *  finished ({exit_code,finished_ms,reason,signal}), removed ({}). Unknown types: merge any data fields that map
 *  onto Agent fields; never throw. Ignore events with seq <= fleet.seq. Events for unknown terminals: create a
 *  minimal agent only for `created`; otherwise ignore. */
export function applyLine(fleet: Fleet, line: string): Fleet {
  if (typeof line !== 'string') return fleet
  const trimmed = line.trim()
  if (!trimmed) return fleet

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return fleet
  }

  if (!isRecord(parsed)) return fleet

  // Snapshot line: { seq, terminals: [...] }
  if (Array.isArray(parsed.terminals)) {
    const snapSeq = finiteNumber(parsed.seq)
    if (snapSeq !== null) {
      return applySnapshot(snapSeq, parsed.terminals)
    }
    return fleet
  }

  // Optional JSON-RPC snapshot wrapper: { method: "snapshot", params: { seq, terminals } }
  if (parsed.method === 'snapshot' && isRecord(parsed.params)) {
    const snapSeq = finiteNumber(parsed.params.seq)
    if (snapSeq !== null && Array.isArray(parsed.params.terminals)) {
      return applySnapshot(snapSeq, parsed.params.terminals)
    }
    return fleet
  }

  // JSON-RPC event line: { method: "event", params: { type, terminal, seq, data } }
  if (parsed.method !== 'event' || !isRecord(parsed.params)) {
    return fleet
  }

  const params = parsed.params
  const type = nonEmptyString(params.type)
  const terminal = nonEmptyString(params.terminal)
  const seq = finiteNumber(params.seq)
  if (!type || !terminal || seq === null) return fleet
  if (seq <= fleet.seq) return fleet

  const data: PlainRecord = isRecord(params.data) ? params.data : {}

  if (type === 'created') {
    const merged: PlainRecord = { ...data, address: nonEmptyString(data.address) ?? terminal }
    const created = toAgent(merged)
    if (!created) return fleet
    return {
      seq,
      isSynced: fleet.isSynced,
      agents: {
        ...fleet.agents,
        [created.address]: created,
      },
    }
  }

  const existing = fleet.agents[terminal]
  if (!existing) return fleet

  if (type === 'removed') {
    const nextAgents = { ...fleet.agents }
    delete nextAgents[terminal]
    return {
      seq,
      isSynced: fleet.isSynced,
      agents: nextAgents,
    }
  }

  let updated: Agent

  if (type === 'foreground') {
    const argv = stringArray(data.argv) ?? existing.argv
    const cwd = typeof data.cwd === 'string' ? data.cwd : existing.cwd
    const program =
      typeof data.name === 'string' ? nonEmptyString(data.name) : existing.program
    const kind = kindOf({ status: existing.status, program, argv })
    updated = {
      ...existing,
      argv,
      cwd,
      program,
      kind,
    }
  } else if (type === 'status') {
    const status =
      'status' in data
        ? data.status === null
          ? null
          : (toStatus(data.status) ?? existing.status)
        : existing.status
    let statusMs = existing.statusMs
    if ('status_ms' in data) {
      statusMs =
        data.status_ms === null ? null : (finiteNumber(data.status_ms) ?? existing.statusMs)
    } else if ('statusMs' in data) {
      statusMs =
        data.statusMs === null ? null : (finiteNumber(data.statusMs) ?? existing.statusMs)
    }
    const turn = finiteNumber(data.turn) ?? existing.turn
    const kind = kindOf({ status, program: existing.program, argv: existing.argv })
    updated = {
      ...existing,
      status,
      statusMs,
      turn,
      kind,
    }
  } else if (type === 'finished') {
    const exitCode =
      'exit_code' in data
        ? data.exit_code === null
          ? null
          : (finiteNumber(data.exit_code) ?? existing.exitCode)
        : existing.exitCode
    const finishedMs =
      'finished_ms' in data
        ? data.finished_ms === null
          ? null
          : (finiteNumber(data.finished_ms) ?? existing.finishedMs)
        : existing.finishedMs
    updated = {
      ...existing,
      state: 'finished',
      exitCode,
      ...exitInfo(data, existing),
      finishedMs,
    }
  } else {
    updated = mergeUnknownData(existing, data)
  }

  return {
    seq,
    isSynced: fleet.isSynced,
    agents: {
      ...fleet.agents,
      [terminal]: updated,
    },
  }
}

/** claude-code/claude -> 'claude'; antigravity/agy/gemini -> 'gemini'; else 'other'. Use status.app, program, argv[0] basename. */
export function kindOf(a: Pick<Agent, 'status' | 'program' | 'argv'>): AgentKind {
  const candidates = [
    normalizeTokenName(a.status?.app),
    normalizeTokenName(a.program),
    normalizeTokenName(a.argv[0]),
  ]
  for (const name of candidates) {
    if (!name) continue
    if (CLAUDE_NAMES.has(name)) return 'claude'
    if (GEMINI_NAMES.has(name)) return 'gemini'
  }
  return 'other'
}

/** True for coding agents (has status.app, or program/argv[0] basename in: claude, agy, antigravity, gemini, codex,
 *  opencode, pi, cursor-agent). Plain shells (zsh, bash, sh, fish) -> false. */
export function isAgent(a: Agent): boolean {
  if (typeof a.status?.app === 'string' && a.status.app.trim().length > 0) {
    return true
  }
  const prog = normalizeTokenName(a.program)
  if (prog && AGENT_NAMES.has(prog)) return true
  const arg0 = normalizeTokenName(a.argv[0])
  if (arg0 && AGENT_NAMES.has(arg0)) return true
  return false
}

/** A coding agent that ended without completing a turn. Plain commands (a build) have no turns, so never. */
function isBeforeFirstTurn(a: Agent): boolean {
  const st = a.status?.state
  return isAgent(a) && a.turn === 0 && st !== 'done' && st !== 'idle'
}

/** True when the terminal ended by itself and went wrong: a non-zero code, a signal, or an agent that quit before
 *  finishing a turn. Ending it through Herdr (`hc kill`) is a choice, not a failure; Claude hears about its own
 *  subagents from the Agent tool. */
export function isFailedExit(a: Agent): boolean {
  if (a.state !== 'finished' || a.exitReason === 'killed' || a.exitReason === 'subagent') return false
  return (a.exitCode !== null && a.exitCode !== 0) || a.signal !== null || isBeforeFirstTurn(a)
}

/** The exit in the mod's own words, to follow the agent's name: `exited with code 2 before finishing its first turn`. */
export function describeExit(a: Agent): string {
  if (a.exitReason === 'killed') return 'was ended'
  const how =
    a.signal !== null
      ? `was stopped by signal ${a.signal}`
      : a.exitCode !== null && a.exitCode !== 0
        ? `exited with code ${a.exitCode}`
        : 'exited'
  return isBeforeFirstTurn(a) ? `${how} before finishing its first turn` : how
}

/** needs-you: status.state blocked or error, or a failed exit. finished: any other finished terminal.
 *  working: status.state working. ready: done or idle. No status yet: working. */
export function groupOf(a: Agent): Group {
  if (a.state === 'finished') return isFailedExit(a) ? 'needs-you' : 'finished'
  const st = a.status?.state
  if (!st) return 'working'
  if (st === 'blocked' || st === 'error') return 'needs-you'
  if (st === 'done' || st === 'idle') return 'ready'
  return 'working'
}

/** Map to the pet: blocked -> needs-you, error -> error, working -> working, done -> done unless `seen` then idle,
 *  idle -> idle, terminal finished -> finished, or error when the exit failed. */
export function petStateOf(a: Agent, seen: boolean): PetState {
  if (a.state === 'finished') return isFailedExit(a) ? 'error' : 'finished'
  const st = a.status?.state
  if (st === 'blocked') return 'needs-you'
  if (st === 'error') return 'error'
  if (st === 'done') return seen ? 'idle' : 'done'
  if (st === 'idle') return 'idle'
  return 'working'
}

/** Group order (GROUP_ORDER), then newest createdMs first. */
export function sortAgents(list: readonly Agent[]): Agent[] {
  return [...list].sort((a, b) => {
    const ga = GROUP_ORDER.indexOf(groupOf(a))
    const gb = GROUP_ORDER.indexOf(groupOf(b))
    if (ga !== gb) return ga - gb
    if (b.createdMs !== a.createdMs) return b.createdMs - a.createdMs
    return a.address.localeCompare(b.address)
  })
}

export function summarize(list: readonly Agent[]): Summary {
  const counts: Summary = {
    'needs-you': 0,
    working: 0,
    ready: 0,
    finished: 0,
  }
  for (const agent of list) {
    counts[groupOf(agent)] += 1
  }
  return counts
}

/** "1 needs you · 2 active · 1 idle" (omit zero parts; "No agents" when empty; finished not mentioned). */
export function summaryText(s: Summary): string {
  const parts: string[] = []
  if (s['needs-you'] > 0) parts.push(`${s['needs-you']} needs you`)
  if (s.working > 0) parts.push(`${s.working} active`)
  if (s.ready > 0) parts.push(`${s.ready} idle`)
  return parts.length > 0 ? parts.join(' · ') : 'No agents'
}

/** 42s, 4m, 1h 3m, 2d */
export function formatElapsed(ms: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '0s'
  const totalSec = Math.floor(ms / 1000)
  if (totalSec < 60) return `${totalSec}s`
  const totalMin = Math.floor(totalSec / 60)
  if (totalMin < 60) return `${totalMin}m`
  const totalHours = Math.floor(totalMin / 60)
  if (totalHours < 24) {
    const remMin = totalMin % 60
    return remMin > 0 ? `${totalHours}h ${remMin}m` : `${totalHours}h`
  }
  const days = Math.floor(totalHours / 24)
  return `${days}d`
}

/** Display name: name, else address. */
export function displayName(a: Agent): string {
  return a.name && a.name.length > 0 ? a.name : a.address
}

function isEnvAssignment(word: string): boolean {
  const eq = word.indexOf('=')
  if (eq <= 0) return false
  const key = word.slice(0, eq)
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
}

function segmentInvokesHcRun(words: string[]): boolean {
  let idx = 0
  while (idx < words.length) {
    const w = words[idx]
    if (w === undefined) break
    if (isEnvAssignment(w) || SHELL_WRAPPERS.has(w)) {
      idx += 1
      continue
    }
    break
  }
  if (idx >= words.length) return false

  const cmd = words[idx]
  if (normalizeTokenName(cmd) !== 'hc') return false

  idx += 1
  while (idx < words.length && words[idx] === '--json') {
    idx += 1
  }
  return idx < words.length && words[idx] === 'run'
}

/** Reads a heredoc delimiter word at `start` (`EOF`, `'EOF'`, `"EOF"`, `\EOF`); null when there is none. */
function readHeredocDelimiter(input: string, start: number): { word: string; end: number } | null {
  let i = start
  let word = ''
  let isQuoted = false
  while (i < input.length && !/[\s;|&<>()]/.test(input[i]!)) {
    const ch = input[i]!
    if (ch === "'" || ch === '"') {
      const close = input.indexOf(ch, i + 1)
      if (close < 0) return null
      word += input.slice(i + 1, close)
      isQuoted = true
      i = close + 1
    } else if (ch === '\\' && i + 1 < input.length) {
      word += input[i + 1]
      isQuoted = true
      i += 2
    } else {
      word += ch
      i += 1
    }
  }
  return word || isQuoted ? { word, end: i } : null
}

/**
 * The command without its heredocs: each `<<WORD` operator and its body are dropped, so body text is never read as
 * shell. A `<<` that opens no heredoc stays as is: a here-string (`<<<`), a shift in `((...))`, or one in quotes or a
 * comment. A heredoc with no closing line runs to the end of the command, as in the shell.
 */
export function stripHeredocs(command: string): string {
  if (!command.includes('<<')) return command
  type Frame = 'command' | 'paren' | 'tick' | 'double' | 'arithmetic'
  const stack: Frame[] = ['command']
  const pending: { word: string; isDash: boolean }[] = []
  let out = ''
  let i = 0
  const take = (n: number) => {
    out += command.slice(i, i + n)
    i += n
  }

  while (i < command.length) {
    const ch = command[i]!
    const top = stack[stack.length - 1]!

    if (ch === '\\') {
      take(2)
      continue
    }
    if (top === 'arithmetic') {
      if (ch === '(') stack.push('arithmetic')
      else if (ch === ')') stack.pop()
      take(1)
      continue
    }
    if (ch === '$' && command.startsWith('$((', i)) {
      stack.push('arithmetic', 'arithmetic')
      take(3)
      continue
    }
    if (ch === '$' && command[i + 1] === '(') {
      stack.push('paren')
      take(2)
      continue
    }
    if (ch === '`') {
      if (top === 'tick') stack.pop()
      else stack.push('tick')
      take(1)
      continue
    }
    if (ch === '"') {
      if (top === 'double') stack.pop()
      else stack.push('double')
      take(1)
      continue
    }
    if (top === 'double') {
      take(1)
      continue
    }

    // Shell code from here on: outside quotes, or in a $(...) or `...` within them.
    if (ch === "'") {
      const close = command.indexOf("'", i + 1)
      take(close < 0 ? command.length - i : close + 1 - i)
      continue
    }
    if (ch === '#' && (i === 0 || /[\s;|&()]/.test(command[i - 1]!))) {
      const eol = command.indexOf('\n', i)
      take(eol < 0 ? command.length - i : eol - i)
      continue
    }
    if (ch === '(') {
      if (command[i + 1] === '(') {
        stack.push('arithmetic', 'arithmetic')
        take(2)
      } else {
        stack.push('paren')
        take(1)
      }
      continue
    }
    if (ch === ')') {
      if (top === 'paren') stack.pop()
      take(1)
      continue
    }
    if (command.startsWith('<<<', i)) {
      take(3)
      continue
    }
    if (command.startsWith('<<', i)) {
      const isDash = command[i + 2] === '-'
      let at = i + (isDash ? 3 : 2)
      while (command[at] === ' ' || command[at] === '\t') at += 1
      const delimiter = readHeredocDelimiter(command, at)
      if (!delimiter) {
        take(2)
        continue
      }
      pending.push({ word: delimiter.word, isDash })
      out += ' '
      i = delimiter.end
      continue
    }
    if (ch === '\n' && pending.length > 0) {
      take(1)
      // The bodies follow this line, in the order their operators appeared.
      for (const { word, isDash } of pending.splice(0, pending.length)) {
        while (i < command.length) {
          const eol = command.indexOf('\n', i)
          const line = command.slice(i, eol < 0 ? command.length : eol).replace(/\r$/, '')
          i = eol < 0 ? command.length : eol + 1
          if ((isDash ? line.replace(/^\t+/, '') : line) === word) break
        }
      }
      continue
    }
    take(1)
  }
  return out
}

/** The names and addresses a command ends: `hc kill <t>` / `hc rm <t>` (also `for n in a b; do hc rm $n`). */
export function endedTargets(command: string): string[] {
  const segments = stripHeredocs(command)
    .split(/&&|\|\||;|\||\n/)
    .map(s => s.trim().split(/\s+/).filter(w => w.length > 0))
  const loops = new Map<string, string[]>()
  for (const words of segments) {
    if (words[0] === 'for' && words[2] === 'in' && words[1]) loops.set(words[1], words.slice(3))
  }
  const targets: string[] = []
  for (const words of segments) {
    const at = words.findIndex((w, i) => (w === 'hc' || w.endsWith('/hc')) && (words[i + 1] === 'kill' || words[i + 1] === 'rm'))
    if (at < 0) continue
    for (const w of words.slice(at + 2)) {
      if (w.startsWith('-') || /[<>]/.test(w)) continue
      const v = /^"?\$\{?(\w+)\}?"?$/.exec(w)
      targets.push(...(v ? (loops.get(v[1] ?? '') ?? []) : [w.replace(/^["']|["']$/g, '')]))
    }
  }
  return targets
}

/** Did this Bash command start a Herdr terminal? (`hc run`, also via full path or after `&&`/`;`.) */
export function mentionsHcRun(source: string): boolean {
  if (typeof source !== 'string' || !source.trim()) return false
  const command = stripHeredocs(source)

  let currentWords: string[] = []
  let currentWord = ''
  let hasWord = false
  let inSingle = false
  let inDouble = false

  const flushWord = () => {
    if (hasWord) {
      currentWords.push(currentWord)
      currentWord = ''
      hasWord = false
    }
  }

  const flushSegment = (): boolean => {
    flushWord()
    if (currentWords.length > 0) {
      const hit = segmentInvokesHcRun(currentWords)
      currentWords = []
      if (hit) return true
    }
    return false
  }

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]

    if (inSingle) {
      if (ch === "'") {
        inSingle = false
      } else {
        currentWord += ch
      }
      continue
    }

    if (inDouble) {
      if (ch === '\\' && i + 1 < command.length) {
        currentWord += command[i + 1]
        i += 1
        continue
      }
      if (ch === '"') {
        inDouble = false
        continue
      }
      if (ch === '$' && command[i + 1] === '(') {
        // Extract balanced $(...) subcommand and inspect it recursively.
        const subEnd = findMatchingParen(command, i + 2)
        if (subEnd > i + 2) {
          if (mentionsHcRun(command.slice(i + 2, subEnd))) return true
          i = subEnd
          continue
        }
      }
      currentWord += ch
      continue
    }

    // Outside quotes
    if (ch === '#') {
      if (!hasWord) {
        if (flushSegment()) return true
        while (i < command.length && command[i] !== '\n') i += 1
        continue
      }
      currentWord += ch
      continue
    }

    if (ch === '\\' && i + 1 < command.length) {
      if (command[i + 1] === '\n') {
        i += 1
        continue
      }
      currentWord += command[i + 1]
      hasWord = true
      i += 1
      continue
    }

    if (ch === "'") {
      inSingle = true
      hasWord = true
      continue
    }

    if (ch === '"') {
      inDouble = true
      hasWord = true
      continue
    }

    if (ch === '$' && command[i + 1] === '(') {
      const subEnd = findMatchingParen(command, i + 2)
      if (subEnd > i + 2) {
        if (mentionsHcRun(command.slice(i + 2, subEnd))) return true
        i = subEnd
        hasWord = true
        continue
      }
    }

    if (ch === '`') {
      const closeTick = command.indexOf('`', i + 1)
      if (closeTick > i + 1) {
        if (mentionsHcRun(command.slice(i + 1, closeTick))) return true
        i = closeTick
        hasWord = true
        continue
      }
    }

    // Command separators: ; && || | & \n ( )
    if (
      ch === ';' ||
      ch === '\n' ||
      ch === '\r' ||
      ch === '|' ||
      ch === '&' ||
      ch === '(' ||
      ch === ')'
    ) {
      if (flushSegment()) return true
      if ((ch === '&' && command[i + 1] === '&') || (ch === '|' && command[i + 1] === '|')) {
        i += 1
      }
      continue
    }

    if (ch === ' ' || ch === '\t') {
      flushWord()
      continue
    }

    currentWord += ch
    hasWord = true
  }

  return flushSegment()
}

function findMatchingParen(input: string, start: number): number {
  let depth = 1
  let inSingle = false
  let inDouble = false
  for (let i = start; i < input.length; i += 1) {
    const ch = input[i]
    if (inSingle) {
      if (ch === "'") inSingle = false
      continue
    }
    if (inDouble) {
      if (ch === '\\') {
        i += 1
        continue
      }
      if (ch === '"') inDouble = false
      continue
    }
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === "'") {
      inSingle = true
    } else if (ch === '"') {
      inDouble = true
    } else if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/** Pull every `{"address":...}` JSON object out of `hc run` stdout (mixed with other text). */
export function parseHcRunOutput(stdout: string): { address: string; name: string | null }[] {
  if (typeof stdout !== 'string' || !stdout) return []
  const results: { address: string; name: string | null }[] = []

  for (let i = 0; i < stdout.length; i += 1) {
    if (stdout[i] !== '{') continue

    let depth = 0
    let inString = false
    let escaped = false
    let matchedEnd = -1

    for (let j = i; j < stdout.length; j += 1) {
      const ch = stdout[j]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === '"') {
          inString = false
        }
        continue
      }

      if (ch === '"') {
        inString = true
      } else if (ch === '{') {
        depth += 1
      } else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          matchedEnd = j
          break
        }
      }
    }

    if (matchedEnd === -1) continue

    const slice = stdout.slice(i, matchedEnd + 1)
    let parsed: unknown
    try {
      parsed = JSON.parse(slice)
    } catch {
      continue
    }

    if (isRecord(parsed)) {
      const address = nonEmptyString(parsed.address)
      if (address) {
        results.push({
          address,
          name: nonEmptyString(parsed.name),
        })
      }
      i = matchedEnd
    }
  }

  return results
}

type TransitionTarget = Transition['to']

function transitionTargetOf(a: Agent | undefined): TransitionTarget | null {
  if (!a) return null
  if (a.state === 'finished') return 'finished'
  const st = a.status?.state
  if (st === 'blocked') return 'needs-you'
  if (st === 'error') return 'error'
  if (st === 'done') return 'done'
  return null
}

function sanitizeMessage(raw: string): string {
  const singleLine = raw
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (singleLine.length <= 160) return singleLine
  return `${singleLine.slice(0, 159).trimEnd()}…`
}

/** Compare an agent before/after an update. Returns a Transition when it ENTERS needs-you (blocked), error,
 *  done (status.state done), or finished (terminal finished); else null. Same state twice -> null.
 *  msg = status.msg (or describeExit for finished), single line, trimmed, <= 160 chars. */
export function transitionOf(prev: Agent | undefined, next: Agent): Transition | null {
  const nextTarget = transitionTargetOf(next)
  if (!nextTarget) return null
  const prevTarget = transitionTargetOf(prev)
  if (prevTarget === nextTarget) return null

  const rawMsg = nextTarget === 'finished' ? describeExit(next) : (next.status?.msg ?? '')

  return {
    address: next.address,
    name: displayName(next),
    kind: next.kind,
    to: nextTarget,
    msg: sanitizeMessage(rawMsg),
    isFailed: isFailedExit(next),
  }
}
