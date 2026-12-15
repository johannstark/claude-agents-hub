// Shared contract for agents-hub. Owned by Claude (the lead). Do not edit.
// Pure data types: no imports, no DOM, no Node APIs.

/** Which CLI runs the agent. Decides the pet's color ramp. */
export type AgentKind = 'claude' | 'gemini' | 'other'

/** What the pet animates. */
export type PetState = 'needs-you' | 'working' | 'done' | 'idle' | 'error' | 'finished'

/** The pet's identity shape, picked by hashing the agent's name. */
export const SHAPES = [
  'cube',
  'tetrahedron',
  'octahedron',
  'hex-prism',
  'icosahedron',
  'wedge',
  'bevel-cube',
  'hex-torus',
] as const
export type Shape = (typeof SHAPES)[number]

/** The sidebar group a card sits in, in display order. */
export type Group = 'needs-you' | 'working' | 'ready' | 'finished'
export const GROUP_ORDER: readonly Group[] = ['needs-you', 'working', 'ready', 'finished']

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

/** A state change worth telling the person or the main session about. */
export type Transition = {
  address: string
  name: string
  kind: AgentKind
  to: 'needs-you' | 'error' | 'done' | 'finished'
  /** One line, already trimmed to <= 160 chars; untrusted text from the agent. */
  msg: string
}

/** Per-group counts for the header, band and widget. */
export type Summary = Record<Group, number>
