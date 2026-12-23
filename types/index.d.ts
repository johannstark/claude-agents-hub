export type AgentKind = 'claude' | 'gemini' | 'other'

/** OSC 7501 status as Herdr reports it (`status` in `hc get --json`). */
export type HcStatus = {
  app?: string
  /** working | idle | done | blocked | error, or something newer: keep unknown values. */
  state: string
  /** For blocked: permission | question | auth. */
  kind?: string
  msg?: string
}

/** One Herdr terminal, normalised from `hc events --json`. */
export type Agent = {
  address: string
  name: string | null
  argv: string[]
  cwd: string
  /** The foreground program's name (`foreground.name`), when known. */
  program: string | null
  kind: AgentKind
  /** Herdr's terminal state: live, finished, or something newer. */
  state: string
  status: HcStatus | null
  statusMs: number | null
  turn: number
  createdMs: number
  finishedMs: number | null
  exitCode: number | null
  /** The signal that ended it, when one did. */
  signal: number | null
  /** Why the terminal finished: `killed` when somebody ended it through Herdr, `exited` when it ended by itself. */
  exitReason: string | null
  labels: Record<string, string>
  parent: string | null
}

/** Everything the mod knows about Herdr right now. */
export type Fleet = {
  /** Highest `seq` applied; -1 before the snapshot. */
  seq: number
  /** True once a snapshot line has been applied. */
  isSynced: boolean
  agents: Record<string, Agent>
}

/** The eight geometric pets. */
export type PetShape = 'cube' | 'tetrahedron' | 'octahedron' | 'hex-prism' | 'icosahedron' | 'wedge' | 'bevel-cube' | 'hex-torus'

/** One tool call a Claude subagent made, for its Live log. */
export type SubActivity = { at: number; tool: string; text: string }

/** A Claude Code subagent of this session (Agent tool), as the sidebar keeps it. */
export type SubAgentRecord = {
  id: string
  name: string
  type: string
  status: 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'
  model: string | null
  effort: string | null
  startMs: number
  endMs: number | null
  tokens: number
  activity: SubActivity[]
  result: 'completed' | 'failed' | 'stopped' | null
}

/** What a card shows under the name; null when unknown. */
export type AgentMetaRecord = { model: string | null; effort: string | null; mode: string | null }

/** Where the `hc events` stream stands. */
export type Conn = 'connecting' | 'ok' | 'offline' | 'missing'

/** What the person has opened or toggled in the sidebar. */
export type ViewState = {
  /** Whose agents the sidebar lists: this session's, or every session's. */
  scope: 'session' | 'all'
  isAutoWake: boolean
  isFinishedOpen: boolean
  /** Addresses whose Peek is open. */
  peeks: string[]
  /** Address whose in-card stop/remove confirmation is open. */
  confirm: string | null
  /** Whether the IDLE section's "End all idle" confirmation is open. */
  confirmIdle: boolean
}

/** One entry in the in-pane removals log (last 5). */
export type RemovalRecord = {
  name: string
  at: number
  by: 'user' | 'claude'
}

/** One rate-limit window (5h or weekly). */
export type QuotaWindowRecord = {
  kind: '5h' | 'weekly'
  usedPct: number | null
  resetsAtMs: number | null
}

/** Quota reading for one provider (Claude or Antigravity). */
export type QuotaSourceRecord = {
  provider: 'claude' | 'antigravity'
  windows: QuotaWindowRecord[]
  extra: { label: string; windows: QuotaWindowRecord[] }[]
  readAtMs: number | null
  error: string | null
}

/** Latest quota readings for Claude and Antigravity. */
export type QuotaState = {
  claude: QuotaSourceRecord | null
  antigravity: QuotaSourceRecord | null
}

/** Buffered streamed output for one Claude subagent. */
export type StreamTailRecord = {
  text: string
  updatedMs: number
}

declare module 'claude-code' {
  interface PluginState {
    'agents-hub': {
      fleet: Shaped<Fleet>
      conn: Shaped<Conn>
      /** Addresses this session spawned or adopted. */
      mine: Shaped<string[]>
      /** Addresses whose "done" the person has seen (pet goes idle). */
      seen: Shaped<string[]>
      view: Shaped<ViewState>
      /** Last `hc read` text per peeked address. */
      tails: Shaped<Record<string, string>>
      /** tool_use_id of each `hc run` Bash call -> the addresses it started. */
      calls: Shaped<Record<string, string[]>>
      /** Model, effort and mode per address, as read from argv and the agent's own screen. */
      meta: Shaped<Record<string, AgentMetaRecord>>
      /** Claude Code subagents of this session, by agent id. */
      subs: Shaped<Record<string, SubAgentRecord>>
      /** Streamed text tail per Claude subagent, by agent id. */
      streams: Shaped<Record<string, StreamTailRecord>>
      /** Latest quota readings for Claude and Antigravity. */
      quota: Shaped<QuotaState>
      /** The newest short message, drawn in the band above the prompt for a few seconds. */
      flash: Shaped<{ text: string; at: number } | null>
      /** Recent removed or ended agents (last 5), shown at the foot of the agent list. */
      removals: Shaped<RemovalRecord[]>
      /** The geometric pet each agent was dealt at random: no two live agents share one while there are shapes left. */
      shapes: Shaped<Record<string, PetShape>>
      /** Bumped on a timer so elapsed times redraw. */
      tick: Shaped<number>
    }
  }
}
