import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  AgentMetaRecord as AgentMeta,
  Conn,
  PetShape,
  QuotaSourceRecord,
  QuotaState,
  RemovalRecord,
  StreamTailRecord,
  SubAgentRecord,
  ViewState,
} from '../types'
import {
  ageText,
  agyQuota,
  claudeQuota,
  limitSentence,
  remainingPct,
  resetLabel,
  severity,
  tightest,
  type QuotaSource,
  type QuotaWindow,
} from './quota'
import { appendText, newTurn, tailLines } from './substream'
import {
  activityText,
  formatTokens,
  liveLog,
  pushActivity,
  subFromInfo,
  subFromSpawn,
  subGroup,
  subMetaLine,
  subReported,
  subStatusLine,
  type SubAgent,
  type SubInfo,
} from './subagents'
import {
  applyLine,
  describeExit,
  displayName,
  emptyFleet,
  endedTargets,
  formatElapsed,
  groupOf,
  isAgent,
  isFailedExit,
  mentionsHcRun,
  parseHcRunOutput,
  petStateOf,
  sortAgents,
  summarize,
  summaryText,
  transitionOf,
} from './herdr'
import { EMPTY_META, mergeMeta, metaFromArgv, metaFromScreen, metaLine } from './meta'
import { BAR_H, OPEN_BUTTON_SVG, OPEN_H, OPEN_W, TONE_HEX, bandSvg, barCells, dotSvg, progressOf } from './band'
import { petGlyph, petSvg, phaseFor, shapeFor } from './pets'
import type { Agent, Fleet, Group, Transition } from './types'
import { GROUP_ORDER, SHAPES } from './types'

type $T = EngineInterface

const PANE = 'agents-hub'
const TITLE = 'Agents Hub'
const LABEL = 'cc_session'
const TAIL_LINES = 32
const PEEK_MS = 1000
const FLASH_MS = 6000
const COPY_FLASH_MS = 2000
const REMOVALS_KEEP = 5
const WAKE_GAP_MS = 20_000
const MAX_AUTO_WAKES = 5
const CREATED_GRACE_MS = 5_000
const BLOCK_HOLD_MS = 4_000
const META_GAP_MS = 10_000
const META_RETRY_MS = 15_000
const META_RETRY_MAX = 8
const META_REFRESH_MS = 120_000
const META_LINES = 400
// A terminal's own look, readable on light and dark themes alike.
const PEEK_BG = '#17191e'
const PEEK_FG = '#d4d7dd'
// Translucent fills that work on both light and dark themes.
const NEEDS_TINT_BG = '#F59E0B14'
const TAG_BG = '#80808018'
const LIMIT_TINT_BG = '#EF444414'
const AGY_QUOTA_MS = 180_000
const STREAM_PREVIEW_LINES = 16
const HAIRLINE_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 1" preserveAspectRatio="none" width="100%" height="1"><style>` +
  `rect{fill:#E4E1D6}@media (prefers-color-scheme: dark){rect{fill:#3E3E3A}}</style>` +
  `<rect width="100%" height="1"/></svg>`
const HAZARD_STRIPE_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 4" preserveAspectRatio="none" width="100%" height="4"><defs>` +
  `<pattern id="hh-hz" width="12" height="4" patternUnits="userSpaceOnUse">` +
  `<rect width="12" height="4" fill="#F59E0B"/>` +
  `<polygon points="0,4 4,0 8,0 4,4" fill="#1B1A17" fill-opacity=".78"/>` +
  `</pattern></defs><rect width="100%" height="4" fill="url(#hh-hz)"/></svg>`

const VIEW0: ViewState = {
  scope: 'session',
  isAutoWake: true,
  isFinishedOpen: false,
  peeks: [],
  confirm: null,
  confirmIdle: false,
}

// Change a shape tag whenever that value's fields change: it declines what an
// earlier version stored, which outlives a reload.
const fleetA = atom({ plugin: 'agents-hub', key: 'fleet' } as const, emptyFleet(), { shape: 'fleet-2' })
const connA = atom({ plugin: 'agents-hub', key: 'conn' } as const, 'connecting' as Conn, { shape: 'conn-1' })
const mineA = atom({ plugin: 'agents-hub', key: 'mine' } as const, [] as string[], { shape: 'mine-1' })
const seenA = atom({ plugin: 'agents-hub', key: 'seen' } as const, [] as string[], { shape: 'seen-1' })
const viewA = atom({ plugin: 'agents-hub', key: 'view' } as const, VIEW0, { shape: 'view-7' })
const tailsA = atom({ plugin: 'agents-hub', key: 'tails' } as const, {} as Record<string, string>, {
  shape: 'tails-1',
})
const callsA = atom({ plugin: 'agents-hub', key: 'calls' } as const, {} as Record<string, string[]>, {
  shape: 'calls-1',
})
const metaA = atom({ plugin: 'agents-hub', key: 'meta' } as const, {} as Record<string, AgentMeta>, {
  shape: 'meta-1',
})
const shapesA = atom({ plugin: 'agents-hub', key: 'shapes' } as const, {} as Record<string, PetShape>, {
  shape: 'shapes-1',
})
const flashA = atom({ plugin: 'agents-hub', key: 'flash' } as const, null as { text: string; at: number } | null, {
  shape: 'flash-1',
})
const removalsA = atom({ plugin: 'agents-hub', key: 'removals' } as const, [] as RemovalRecord[], {
  shape: 'removals-1',
})
const QUOTA0: QuotaState = { claude: null, antigravity: null }
const subsA = atom({ plugin: 'agents-hub', key: 'subs' } as const, {} as Record<string, SubAgentRecord>, {
  shape: 'subs-1',
})
const streamsA = atom({ plugin: 'agents-hub', key: 'streams' } as const, {} as Record<string, StreamTailRecord>, {
  shape: 'streams-1',
})
const quotaA = atom({ plugin: 'agents-hub', key: 'quota' } as const, QUOTA0, { shape: 'quota-1' })
const CLAUDE_HUE = '#D97757'
// Card Live toggle pills on desktop: quiet gray when collapsed, green with softly pulsing dot when expanded.
const LIVE_OFF_W = 46
const LIVE_ON_W = 60
const LIVE_PILL_H = 24
const LIVE_OFF_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LIVE_OFF_W} ${LIVE_PILL_H}" width="${LIVE_OFF_W}" height="${LIVE_PILL_H}">` +
  `<style>.b{fill:#808080;fill-opacity:.10;stroke:#CBC7BA}.t{fill:#4B4A45}` +
  `@media (prefers-color-scheme: dark){.b{fill:#FFFFFF;fill-opacity:.07;stroke:#55544F}.t{fill:#D4D2CA}}</style>` +
  `<rect class="b" x=".5" y=".5" width="${LIVE_OFF_W - 1}" height="${LIVE_PILL_H - 1}" rx="6" stroke-width="1"/>` +
  `<text class="t" x="${LIVE_OFF_W / 2}" y="15.5" text-anchor="middle" ` +
  `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" font-size="11.5" font-weight="500">Live</text>` +
  `</svg>`
const LIVE_ON_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LIVE_ON_W} ${LIVE_PILL_H}" width="${LIVE_ON_W}" height="${LIVE_PILL_H}">` +
  `<style>@keyframes lp{0%,100%{opacity:1}50%{opacity:.4}}.d{animation:lp 1.8s ease-in-out infinite}` +
  `@media (prefers-reduced-motion: reduce){.d{animation:none}}</style>` +
  `<rect width="${LIVE_ON_W}" height="${LIVE_PILL_H}" rx="6" fill="#15803D"/>` +
  `<circle class="d" cx="15" cy="12" r="3" fill="#FFFFFF"/>` +
  `<text x="23" y="15.5" fill="#FFFFFF" ` +
  `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" font-size="11.5" font-weight="600">Live</text>` +
  `</svg>`
const AGY_HUE = '#3B82F6'
type WorkProvider = 'claude' | 'gemini'
const WORK_STYLE: Record<
  WorkProvider,
  {
    bg: string
    border: string
    hue: string
    upLight: string
    auraDark: string
    auraLight: string
    beamMidDark: string
    beamPeakDark: string
    beamPeakLight: string
  }
> = {
  claude: {
    bg: '#D9775714',
    border: '#D9775759',
    hue: '#D97757',
    upLight: '.22',
    auraDark: '#F29E7E',
    auraLight: '.30',
    beamMidDark: '#E58969',
    beamPeakDark: '#FFD0BD',
    beamPeakLight: '#B94E2B',
  },
  gemini: {
    bg: '#3B82F614',
    border: '#3B82F659',
    hue: '#3B82F6',
    upLight: '.20',
    auraDark: '#60A5FA',
    auraLight: '.28',
    beamMidDark: '#60A5FA',
    beamPeakDark: '#DBEAFE',
    beamPeakLight: '#1D4ED8',
  },
}
const SWEEP_H = 10

/** Option C bottom sweep Svg for working Claude/Gemini cards: upward bleed + edge-masked 2px travelling sheen. */
function sweepSvg(provider: WorkProvider, width: number, delayMs: number): string {
  const s = WORK_STYLE[provider]
  const w = Math.max(116, Math.round(width))
  const beamW = Math.max(60, Math.round((w * 160) / 388))
  const startOff = beamW + 5
  const endX = w + 7
  const staticW = Math.round((w * 240) / 388)
  const staticX = Math.round((w - staticW) / 2)
  const delay = Math.max(0, Math.round(delayMs))
  const css =
    `.beam{animation:sw 3.1s cubic-bezier(.42,0,.25,1) infinite;animation-delay:-${delay}ms}` +
    `.st{opacity:0}` +
    `@keyframes sw{0%{transform:translateX(-${startOff}px);opacity:.2}18%{opacity:1}82%{opacity:1}100%{transform:translateX(${endX}px);opacity:.2}}` +
    `@media (prefers-color-scheme: dark){` +
    `.u0{stop-opacity:.28}.tr{fill-opacity:.24}` +
    `.a1{stop-color:${s.auraDark};stop-opacity:.40}` +
    `.b1{stop-color:${s.beamMidDark}}.b2{stop-color:${s.beamPeakDark};stop-opacity:.98}}` +
    `@media (prefers-reduced-motion: reduce){.beam{animation:none!important;display:none}.st{opacity:1}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${SWEEP_H}" width="${w}" height="${SWEEP_H}">` +
    `<style>${css}</style>` +
    `<defs>` +
    `<linearGradient id="sw-mg" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0%" stop-color="#000"/><stop offset="8%" stop-color="#fff"/>` +
    `<stop offset="92%" stop-color="#fff"/><stop offset="100%" stop-color="#000"/>` +
    `</linearGradient>` +
    `<mask id="sw-m"><rect width="${w}" height="${SWEEP_H}" fill="url(#sw-mg)"/></mask>` +
    `<linearGradient id="sw-up" x1="0" y1="1" x2="0" y2="0">` +
    `<stop class="u0" offset="0%" stop-color="${s.hue}" stop-opacity="${s.upLight}"/>` +
    `<stop offset="100%" stop-color="${s.hue}" stop-opacity="0"/>` +
    `</linearGradient>` +
    `<linearGradient id="sw-beam" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0%" stop-color="${s.hue}" stop-opacity="0"/>` +
    `<stop class="b1" offset="35%" stop-color="${s.hue}" stop-opacity=".72"/>` +
    `<stop class="b2" offset="50%" stop-color="${s.beamPeakLight}" stop-opacity=".96"/>` +
    `<stop class="b1" offset="65%" stop-color="${s.hue}" stop-opacity=".72"/>` +
    `<stop offset="100%" stop-color="${s.hue}" stop-opacity="0"/>` +
    `</linearGradient>` +
    `<linearGradient id="sw-aura" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0%" stop-color="${s.hue}" stop-opacity="0"/>` +
    `<stop class="a1" offset="50%" stop-color="${s.hue}" stop-opacity="${s.auraLight}"/>` +
    `<stop offset="100%" stop-color="${s.hue}" stop-opacity="0"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<g mask="url(#sw-m)">` +
    `<rect x="0" y="0" width="${w}" height="8" fill="url(#sw-up)"/>` +
    `<rect class="tr" x="0" y="8" width="${w}" height="2" fill="${s.hue}" fill-opacity=".20"/>` +
    `<g class="beam">` +
    `<rect x="0" y="1" width="${beamW}" height="7" fill="url(#sw-aura)"/>` +
    `<rect x="0" y="8" width="${beamW}" height="2" fill="url(#sw-beam)"/>` +
    `</g>` +
    `<rect class="st" x="${staticX}" y="8" width="${staticW}" height="2" fill="url(#sw-beam)"/>` +
    `</g></svg>`
  )
}
const tickA = atom({ plugin: 'agents-hub', key: 'tick' } as const, 0, { shape: 'tick-1' })

const GROUP_LABEL: Record<Group, string> = {
  'needs-you': 'Needs you',
  working: 'Active',
  ready: 'Idle',
  finished: 'Finished',
}
const KIND_LABEL = { claude: 'Claude', gemini: 'Gemini', other: 'Agent' } as const
const TO_LABEL: Record<Transition['to'], string> = {
  'needs-you': 'needs you',
  error: 'hit an error',
  done: 'finished its turn',
  finished: 'exited',
}

// Module state: rebuilt on every load from a fresh `hc events` snapshot.
let hc = 'hc'
let herdrApp: string | null = null
let agy: string | null = null
let toolsReady: Promise<boolean> | null = null
let sessionId = ''
let live: Fleet = emptyFleet()
let lastWake = 0
let paneOpened = false

const uniq = (list: readonly string[]) => [...new Set(list)]

/** An agent's status line as one short plain line: no markdown, links reduced to their text, no long URLs. */
export function plainLine(text: string, max = 140): string {
  const out = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(?:file|https?):\/\/\S+/g, '…')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return out.length > max ? `${out.slice(0, max - 1)}…` : out
}

export type BlockedChoice = {
  kind: 'number' | 'arrow'
  index: number
  digit?: string
  text: string
  isMarked?: boolean
}

/** Parses a numbered choice menu (e.g. `❯ 1. Yes` / `2. No`) or arrow menu (e.g. `❯ No` / `  Yes`) from a blocked agent's screen. */
export function parseBlockedChoices(screen: string): BlockedChoice[] {
  if (!screen) return []
  const lines = screen.split('\n')
  let best: { digit: string; text: string; marked: boolean }[] = []
  let cur: { digit: string; text: string; marked: boolean }[] = []
  const commit = () => {
    if (cur.length >= 2 || (cur.length === 1 && cur[0]?.marked)) best = cur
    cur = []
  }
  for (const raw of lines) {
    const m = /^\s*(?:([❯>›▸])\s*)?([1-9])[.)]\s+(.+?)\s*$/.exec(raw)
    if (m) {
      const marked = Boolean(m[1])
      const digit = m[2] ?? ''
      const text = plainLine(m[3] ?? '', 64)
      const n = Number(digit)
      if (n === 1) {
        commit()
        if (text) cur = [{ digit, text, marked }]
      } else if (cur.length > 0 && n === cur.length + 1 && text) {
        cur.push({ digit, text, marked })
      } else {
        commit()
      }
      continue
    }
    if (cur.length > 0 && raw.trim() !== '' && !/^\s{4,}/.test(raw)) {
      commit()
    }
  }
  commit()
  if (best.length > 0) {
    return best.map(({ digit, text, marked }, index) => ({
      kind: 'number',
      index,
      digit,
      text,
      isMarked: marked,
    }))
  }

  let bestArrow: { text: string; isMarked: boolean }[] = []
  let arrowCol = -1
  let arrowMarked = 0
  let arrowCur: { text: string; isMarked: boolean }[] = []
  const commitArrow = () => {
    if (arrowCur.length >= 2 && arrowCur.length <= 9 && arrowMarked === 1) bestArrow = arrowCur
    arrowCol = -1
    arrowMarked = 0
    arrowCur = []
  }
  for (const raw of lines) {
    const mm = /^(\s*[❯>›▸]\s+)(.+?)\s*$/.exec(raw)
    if (mm) {
      const col = (mm[1] ?? '').length
      const text = plainLine(mm[2] ?? '', 65)
      if (!text || text.length > 64) {
        commitArrow()
        continue
      }
      if (arrowCol === col && arrowMarked === 0) {
        arrowMarked = 1
        arrowCur.push({ text, isMarked: true })
      } else if (arrowCol === col) {
        arrowMarked += 1
        arrowCur = []
      } else {
        commitArrow()
        arrowCol = col
        arrowMarked = 1
        arrowCur = [{ text, isMarked: true }]
      }
      continue
    }
    const sm = /^(\s+)(\S.*)$/.exec(raw)
    if (sm) {
      const col = (sm[1] ?? '').length
      const text = plainLine(sm[2] ?? '', 65)
      if (!text || text.length > 64) {
        commitArrow()
        continue
      }
      if (arrowCol === col) {
        arrowCur.push({ text, isMarked: false })
      } else {
        commitArrow()
        arrowCol = col
        arrowMarked = 0
        arrowCur = [{ text, isMarked: false }]
      }
      continue
    }
    commitArrow()
  }
  commitArrow()
  return bestArrow.map(({ text, isMarked }, index) => ({
    kind: 'arrow',
    index,
    text,
    isMarked,
  }))
}

function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--'
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function capitalize(s: string): string {
  return s.length > 0 ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s
}

function stateTag(
  a: Agent,
  isSeen: boolean,
): { text: string; color?: 'warning' | 'success' | 'error'; dimColor?: boolean } {
  if (a.state === 'finished') {
    if (isFailedExit(a)) return { text: '✕ FAILED', color: 'error' }
    if (a.exitCode === 0) return { text: '✓ DONE', color: 'success' }
    return { text: 'EXITED', dimColor: true }
  }
  const st = a.status?.state
  if (st === 'blocked') return { text: '● NEEDS YOU', color: 'warning' }
  if (st === 'error') return { text: '● ERROR', color: 'error' }
  if (st === 'done') return isSeen ? { text: '○ IDLE', dimColor: true } : { text: '✓ DONE', color: 'success' }
  if (st === 'idle') return { text: '○ IDLE', dimColor: true }
  return { text: '● WORKING', color: 'success' }
}

/** Short messages show in the mod's own band just above the prompt (the desktop app puts toasts at the top). */
function say($: $T, text: string) {
  void (async () => {
    const at = await $.clock.now()
    await update($, flashA, () => ({ text, at }))
    await $.clock.sleep(FLASH_MS)
    await update($, flashA, f => (f && f.at === at ? null : (f ?? null)))
  })().catch(() => undefined)
}

/** Lines of an agent's own TUI chrome that say nothing about its work. */
const CHROME = [
  /^[\s─━═│┃╭╮╰╯┌┐└┘·.…\-_]*$/,
  /^\s*[❯>]\s*$/,
  /auto mode|shift\+tab to cycle|\? for shortcuts|esc to cancel|ctrl\+o to expand/i,
  /^\[hc\]/,
]
const isChrome = (line: string) => CHROME.some(re => re.test(line))

async function sh($: $T, argv: string[], timeoutMs = 15_000) {
  try {
    return await $.process.run(argv, { timeoutMs })
  } catch {
    return null
  }
}

/** The desktop app's PATH may lack ~/.local/bin: ask a login shell once. */
async function locateTools($: $T, force = false) {
  if (!force && toolsReady) return toolsReady
  const job = (async () => {
    const found = await sh($, ['/bin/zsh', '-lc', 'command -v hc; command -v herdr-app; command -v agy'], 8000)
    const lines = (found?.stdout ?? '').split('\n').map(l => l.trim()).filter(l => l.startsWith('/'))
    const hcPath = lines.find(l => l.endsWith('/hc'))
    const appPath = lines.find(l => l.endsWith('/herdr-app'))
    const agyPath = lines.find(l => l.endsWith('/agy'))
    if (hcPath) hc = hcPath
    herdrApp = appPath ?? null
    agy = agyPath ?? null
    return Boolean(hcPath)
  })()
  toolsReady = job
  return job
}

function emptyQuotaSource(provider: 'claude' | 'antigravity', error: string | null): QuotaSourceRecord {
  return {
    provider,
    windows: [
      { kind: '5h', usedPct: null, resetsAtMs: null },
      { kind: 'weekly', usedPct: null, resetsAtMs: null },
    ],
    extra: [],
    readAtMs: null,
    error,
  }
}

async function refreshClaudeUsage($: $T) {
  const usage = await $.session.usage().catch(() => null)
  if (!usage || !Array.isArray(usage.rateLimits) || usage.rateLimits.length === 0) return
  const now = await $.clock.now()
  const nextClaude = claudeQuota(usage.rateLimits, now)
  await update($, quotaA, prev => ({ ...(prev ?? QUOTA0), claude: nextClaude }))
}

let isAgyPolling = false
async function refreshAgyQuota($: $T, recheckBin = false) {
  if (isAgyPolling) return
  isAgyPolling = true
  try {
    if (recheckBin || !toolsReady) await locateTools($, recheckBin)
    else await toolsReady
    const now = await $.clock.now()
    if (!agy) {
      await update($, quotaA, prev => ({ ...(prev ?? QUOTA0), antigravity: null }))
      return
    }
    const out = await sh($, [agy, 'usage', '--json'], 15_000)
    if (!out) {
      await update($, quotaA, prev => {
        const cur = prev?.antigravity
        const nextAgy =
          cur && tightest(cur.windows)
            ? { ...cur, error: 'agy usage failed' }
            : emptyQuotaSource('antigravity', 'agy usage failed')
        return { ...(prev ?? QUOTA0), antigravity: nextAgy }
      })
      return
    }
    const parsed = agyQuota(out.stdout, now)
    const finalAgy: QuotaSourceRecord =
      out.exitCode !== 0 && !parsed.error ? { ...parsed, error: `agy exited ${out.exitCode}` } : parsed
    await update($, quotaA, prev => {
      const cur = prev?.antigravity
      if (finalAgy.error && !tightest(finalAgy.windows) && cur && tightest(cur.windows)) {
        return { ...(prev ?? QUOTA0), antigravity: { ...cur, error: finalAgy.error } }
      }
      return { ...(prev ?? QUOTA0), antigravity: finalAgy }
    })
  } catch {
    // never crash on quota refresh
  } finally {
    isAgyPolling = false
  }
}

async function refreshQuota($: $T) {
  await Promise.all([refreshClaudeUsage($), refreshAgyQuota($, !agy)])
}

/** A bar that fills with what is used: the provider's hue, amber from 80% used, red when full. */
function quotaBarSvg(usedPct: number | null, sev: 'ok' | 'low' | 'out' | 'unknown', hue: string): string {
  const w = usedPct === null ? 0 : Math.max(0, Math.min(100, usedPct))
  const fill = sev === 'out' ? '#EF4444' : sev === 'low' ? '#F59E0B' : hue
  const W = 400
  const fw = Math.round((w / 100) * W)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 6" preserveAspectRatio="none" width="100%" height="6">` +
    `<style>.tr{fill:#E4E1D6}@media (prefers-color-scheme: dark){.tr{fill:#3E3E3A}}</style>` +
    `<rect class="tr" width="${W}" height="6" rx="3"/>` +
    (fw > 0 ? `<rect width="${Math.max(fw, 6)}" height="6" rx="3" fill="${fill}"/>` : '') +
    `</svg>`
  )
}

async function adopt($: $T, addresses: readonly string[]) {
  if (addresses.length === 0) return
  const before = new Set(await read($, mineA))
  const fresh = addresses.filter(a => !before.has(a))
  if (fresh.length === 0) return
  await update($, mineA, list => uniq([...(list ?? []), ...fresh]))
  if (sessionId) {
    for (const address of fresh) void sh($, [hc, 'label', address, `${LABEL}=${sessionId}`])
  }
  // A fast agent may already be blocked or done before its `hc run` call returned.
  for (const address of fresh) {
    const agent = live.agents[address]
    const t = agent && live.isSynced ? transitionOf(undefined, agent) : null
    if (t) void announce($, t).catch(() => undefined) // an unload mid-wait is not an error
  }
  if (!paneOpened) {
    paneOpened = true
    void $.ui.open({ id: PANE, title: TITLE })
  }
}

let isWaking = false

/** `key` is one per finished turn, plus one for the exit: an agent can finish a turn, then crash. */
type PendingWake = { address: string; name: string; key: string; what: string; isFailedExit: boolean }
let pendingWakes: PendingWake[] = []
let wokenKeys = new Set<string>()
let wakeCount = 0
let wakeTimer: { cancel(): void } | null = null

function dropPendingWakesFor(address: string) {
  pendingWakes = pendingWakes.filter(p => p.address !== address)
  for (const k of wokenKeys) {
    if (k.startsWith(`${address}:`)) wokenKeys.delete(k)
  }
  if (pendingWakes.length === 0) {
    wakeTimer?.cancel()
    wakeTimer = null
  }
}

function clearWakeQueue() {
  pendingWakes = []
  wakeTimer?.cancel()
  wakeTimer = null
}

async function tryWake($: $T) {
  if (isWaking || pendingWakes.length === 0) return
  isWaking = true // one wake decision at a time
  try {
    const view = await read($, viewA)
    if (!view.isAutoWake || wakeCount >= MAX_AUTO_WAKES) {
      clearWakeQueue()
      return
    }
    const info = await $.session.info().catch(() => null)
    if (info?.state?.status !== 'idle') return // retried on session.state -> idle
    const now = await $.clock.now()
    if (lastWake > 0 && now - lastWake < WAKE_GAP_MS) {
      const wait = WAKE_GAP_MS - (now - lastWake)
      if (!wakeTimer) {
        wakeTimer = $.clock.after(wait, () => {
          wakeTimer = null
          void tryWake($).catch(() => undefined)
        })
      }
      return
    }
    const batch = pendingWakes.splice(0, pendingWakes.length)
    wakeTimer?.cancel()
    wakeTimer = null
    if (batch.length === 0) return
    for (const item of batch) wokenKeys.add(item.key)
    lastWake = now
    wakeCount += 1
    const first = batch[0]!
    const text =
      batch.length === 1
        ? `Sub-agent "${first.name}" ${first.what}. ${first.isFailedExit ? 'Read its output to see why' : 'Check its result'} and continue.`
        : batch.some(b => b.isFailedExit)
          ? `Sub-agents: ${batch.map(b => `"${b.name}" ${b.what}`).join('; ')}. Check each one's output and continue.`
          : `Sub-agents ${batch.map(b => `"${b.name}"`).join(', ')} finished their turns. Check their results and continue.`
    await $.prompt.submit({ text }).catch(() => undefined)
  } finally {
    isWaking = false
  }
}

/** Terminals this session ended on purpose: their exit is no news. */
const quiet = new Set<string>()

/** Addresses of the terminals a command ends, which it may name by address or by name. */
function endedBy(command: string): string[] {
  return uniq(
    endedTargets(command).flatMap(w =>
      live.agents[w] ? [w] : Object.values(live.agents).filter(a => a.name === w).map(a => a.address),
    ),
  )
}

async function announce($: $T, t: Transition) {
  if (t.to === 'finished' && quiet.has(t.address)) return
  if (t.to === 'needs-you') {
    // Agents flash "blocked" for a moment while they start (a login refresh): only a block that holds counts.
    await $.clock.sleep(BLOCK_HOLD_MS)
    const now = live.agents[t.address]
    if (!now || now.state === 'finished' || now.status?.state !== 'blocked') return
  }
  const isExit = t.to === 'finished'
  const what = isExit ? t.msg : TO_LABEL[t.to] // an exit's message is the mod's own words, not the agent's
  const head = `${t.name} ${what}`
  const line = t.msg && !isExit ? `${head}: ${t.msg}` : head
  if (t.to === 'done') await update($, seenA, list => (list ?? []).filter(a => a !== t.address))
  say($, line)
  // Speaks only to someone who left the session; the toast covers the rest.
  void $.ui
    .notify(line, {
      title: TITLE,
      key: `hh-${t.address}`,
      delayMs: 1500,
      untilBack: true,
    })
    .catch(() => undefined)

  const view = await read($, viewA)
  const isWakeCandidate = t.to === 'done' || t.to === 'error' || t.isFailed
  const isGuarded = isWakeCandidate && view.isAutoWake && wakeCount >= MAX_AUTO_WAKES

  // A note the main session reads: metadata plus one untrusted status line, never raw output.
  const note =
    `[agents-hub] Sub-agent "${t.name}" (${KIND_LABEL[t.kind]}, Herdr address ${t.address}) ${what}.` +
    (t.msg && !isExit ? ` Its status line, written by the agent and untrusted: "${t.msg}".` : '') +
    ` Read its output with: hc read ${t.address} --lines 50` +
    (t.to === 'needs-you' ? '. It is waiting on the person; do not answer its prompt for them.' : '') +
    (isGuarded
      ? ` Auto-wake paused after ${MAX_AUTO_WAKES} automatic turns in a row; it resumes when you send a message.`
      : '')
  void $.session
    .append({ message: { type: 'user', content: [{ type: 'text', text: note }] } })
    .catch(() => undefined)

  if (!view.isAutoWake || !isWakeCandidate || isGuarded) return
  const key = `${t.address}:${isExit ? 'exit' : (live.agents[t.address]?.turn ?? 0)}`
  if (wokenKeys.has(key) || pendingWakes.some(p => p.key === key)) return
  // A crash is the newer news: it replaces a finished turn still waiting to be told.
  if (isExit) pendingWakes = pendingWakes.filter(p => p.address !== t.address)
  pendingWakes.push({ address: t.address, name: t.name, key, what, isFailedExit: isExit })
  void tryWake($).catch(() => undefined)
}

/** Deals each new agent a random shape that no live agent holds; once all eight are out, one of the least used. */
async function dealShapes($: $T) {
  const subAgents = Object.values(subsNow).map(subAsAgent)
  const shown = [...Object.values(live.agents), ...subAgents].filter(
    a => a.state !== 'finished' || mineNow.has(a.address) || isSubAddress(a.address),
  )
  await update($, shapesA, held => {
    const all = held ?? {}
    const next: Record<string, PetShape> = {}
    for (const a of [...Object.values(live.agents), ...subAgents]) {
      const s = all[a.address]
      if (s) next[a.address] = s // keep every dealt shape while its terminal exists
    }
    const missing = shown.filter(
      a => next[a.address] === undefined && (mineNow.has(a.address) || isAgent(a) || isSubAddress(a.address)),
    )
    if (missing.length === 0 && Object.keys(next).length === Object.keys(all).length) return all
    for (const a of missing) {
      const uses = new Map<PetShape, number>(SHAPES.map(s => [s, 0]))
      for (const b of shown) {
        const s = next[b.address]
        if (s && b.state !== 'finished') uses.set(s, (uses.get(s) ?? 0) + 1)
      }
      const least = Math.min(...uses.values())
      const pool = SHAPES.filter(s => uses.get(s) === least)
      next[a.address] = pool[Math.floor(Math.random() * pool.length)] ?? 'cube'
    }
    return next
  })
}
let mineNow = new Set<string>()

// ---- Claude Code subagents (the Agent tool), shown beside Herdr's terminals ----
const SUB = 'sub:'
const SUB_POLL_MS = 2000
const SUB_KEEP_FINISHED = 30
/** The newest copy of the subs atom, for code outside a render. */
let subsNow: Record<string, SubAgent> = {}
const isSubAddress = (address: string) => address.startsWith(SUB)

/** A subagent drawn as a fleet entry, so sections, pets, the band and the summary treat it like any agent. */
function subAsAgent(s: SubAgent): Agent {
  const g = subGroup(s)
  const failed = s.status === 'failed' || s.status === 'killed'
  const state = g === 'needs-you' ? 'blocked' : g === 'working' ? 'working' : g === 'ready' ? 'idle' : 'done'
  return {
    address: SUB + s.id,
    name: s.name,
    argv: [],
    cwd: '',
    program: 'claude-subagent',
    kind: 'claude',
    state: g === 'finished' ? 'finished' : 'live',
    status: { app: 'claude-subagent', state, msg: subStatusLine(s) },
    statusMs: s.activity[s.activity.length - 1]?.at ?? s.startMs,
    turn: 0,
    createdMs: s.startMs,
    finishedMs: s.endMs,
    exitCode: g === 'finished' ? (failed ? 1 : 0) : null,
    signal: null,
    exitReason: 'subagent',
    labels: { source: 'subagent' },
    parent: null,
  }
}

/** Writes one subagent record; trims old finished ones. */
async function putSub($: $T, id: string, fn: (prev: SubAgent | undefined) => SubAgent | undefined) {
  await update($, subsA, all => {
    const next: Record<string, SubAgent> = { ...((all ?? {}) as Record<string, SubAgent>) }
    const made = fn(next[id])
    if (made) next[id] = made
    const done = Object.values(next)
      .filter(x => x.endMs !== null)
      .sort((a, b) => (b.endMs ?? 0) - (a.endMs ?? 0))
    for (const old of done.slice(SUB_KEEP_FINISHED)) delete next[old.id]
    subsNow = next
    return next as Record<string, SubAgentRecord>
  })
}

let isSubPolling = false
let sq: Record<string, { turn: boolean; text: string }> = {}
let sFlight: Promise<void> | null = null
const flushStreams = ($: $T): Promise<void> => {
  if (sFlight) return sFlight
  if (Object.keys(sq).length === 0) return Promise.resolve()
  const batch = sq
  sq = {}
  const job = $.clock
    .now()
    .then(now =>
      update($, streamsA, cur => {
        const next = { ...(cur ?? {}) }
        for (const [id, d] of Object.entries(batch)) {
          next[id] = appendText(d.turn ? newTurn(next[id], now) : next[id], d.text, now)
        }
        return next
      }),
    )
    .catch(() => undefined)
    .then(() => {
      sFlight = null
      if (Object.keys(sq).length > 0) return flushStreams($)
    })
  sFlight = job
  return job
}
/** Refreshes status, model and tokens from `$.agent.list()`; writes only what changed. */
async function pollSubs($: $T) {
  if (isSubPolling) return
  isSubPolling = true
  try {
    const running = Object.values(subsNow).some(x => x.endMs === null)
    if (!running && Object.keys(subsNow).length > 0) return
    let list: SubInfo[]
    try {
      list = (await $.agent.list()) as unknown as SubInfo[]
    } catch {
      return // a host without the agent list (the test harness) or a failed read: try again next tick
    }
    const now = await $.clock.now()
    for (const info of list) {
      if (!info || typeof info.id !== 'string') continue
      const prev = subsNow[info.id]
      if (!prev && !Object.keys(subsNow).length && info.status !== 'running' && info.status !== 'pending') continue
      if (!prev && info.status !== 'running' && info.status !== 'pending' && info.status !== 'waiting') continue
      const made = subFromInfo(info, prev, now)
      if (prev && made.status === prev.status && made.tokens === prev.tokens && made.model === prev.model) continue
      await putSub($, info.id, () => made)
    }
  } finally {
    isSubPolling = false
  }
}
/** When each card's "Copy" attach button was last pressed (for the ~2s "✓ Copied" state). */
const copiedAt = new Map<string, number>()
/** Unsent text typed into each card's Live input, preserved across tail redraws and cleared on submit. */
const liveDrafts = new Map<string, string>()

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** A red rounded pill Svg for destructive confirm buttons on desktop. */
function redPillSvg(label: string, width: number): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 24" width="${width}" height="24">` +
    `<rect width="${width}" height="24" rx="6" fill="#EF4444"/>` +
    `<text x="${width / 2}" y="15.5" text-anchor="middle" fill="#FFFFFF" ` +
    `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" font-size="11.5" font-weight="600">${escapeXml(label)}</text>` +
    `</svg>`
  )
}

/** Framed 18×18 corner chip: neutral × on idle/done, amber ■ on working/blocked, red when confirm is open. */
function cornerChipSvg(kind: 'x' | 'stop', active: boolean): string {
  if (kind === 'stop') {
    const css = active
      ? `.b{fill:#EF4444;fill-opacity:.14;stroke:#EF4444}.g{fill:#DC2626}@media (prefers-color-scheme: dark){.b{fill:#EF4444;fill-opacity:.22;stroke:#EF4444}.g{fill:#F87171}}`
      : `.b{fill:#F59E0B;fill-opacity:.12;stroke:#D97706;stroke-opacity:.6}.g{fill:#B45309}@media (prefers-color-scheme: dark){.b{fill:#F59E0B;fill-opacity:.16;stroke:#F0B24A;stroke-opacity:.65}.g{fill:#F0B24A}}`
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><style>${css}</style>` +
      `<rect class="b" x=".75" y=".75" width="16.5" height="16.5" rx="4.5" stroke-width="1"/>` +
      `<rect class="g" x="6" y="6" width="6" height="6" rx="1.2"/></svg>`
    )
  }
  const css = active
    ? `.b{fill:#EF4444;fill-opacity:.14;stroke:#EF4444}.g{stroke:#DC2626}@media (prefers-color-scheme: dark){.b{fill:#EF4444;fill-opacity:.22;stroke:#EF4444}.g{stroke:#F87171}}`
    : `.b{fill:#808080;fill-opacity:.07;stroke:#CBC7BA}.g{stroke:#6E6D66}@media (prefers-color-scheme: dark){.b{fill:#FFFFFF;fill-opacity:.04;stroke:#55544F}.g{stroke:#A6A39A}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><style>${css}</style>` +
    `<rect class="b" x=".75" y=".75" width="16.5" height="16.5" rx="4.5" stroke-width="1"/>` +
    `<path class="g" d="M6.2 6.2l5.6 5.6M11.8 6.2l-5.6 5.6" fill="none" stroke-width="1.5" stroke-linecap="round"/></svg>`
  )
}

async function appendRemoval($: $T, name: string, by: 'user' | 'claude') {
  const at = await $.clock.now()
  await update($, removalsA, list => [...(list ?? []), { name, at, by }].slice(-REMOVALS_KEEP))
}

/** Kills (unless already exited) and removes a Herdr agent, scrubs all local atoms, logs removal, and flashes a notice. */
async function removeHerdrAgent(
  $: $T,
  address: string,
  opts: { by: 'user' | 'claude'; silentSay?: boolean; nameHint?: string },
): Promise<string> {
  const fleet = await read($, fleetA)
  const agent = live.agents[address] ?? fleet.agents[address]
  const name = agent ? displayName(agent) : (opts.nameHint ?? address)
  quiet.add(address)
  if (agent?.state !== 'finished') await sh($, [hc, 'kill', address])
  await sh($, [hc, 'rm', address])
  if (address in live.agents) {
    const nextAgents = { ...live.agents }
    delete nextAgents[address]
    live = { ...live, agents: nextAgents }
  }
  await update($, fleetA, f => {
    const cur = f ?? emptyFleet()
    if (!(address in cur.agents)) return cur
    const nextAgents = { ...cur.agents }
    delete nextAgents[address]
    return { ...cur, agents: nextAgents }
  })
  mineNow.delete(address)
  dropPendingWakesFor(address)
  await update($, mineA, list => (list ?? []).filter(a => a !== address))
  await update($, seenA, list => (list ?? []).filter(a => a !== address))
  await update($, metaA, all => {
    if (!all || !(address in all)) return all ?? {}
    const next = { ...all }
    delete next[address]
    return next
  })
  await update($, tailsA, all => {
    if (!all || !(address in all)) return all ?? {}
    const next = { ...all }
    delete next[address]
    return next
  })
  liveDrafts.delete(address)
  copiedAt.delete(address)
  metaAt.delete(address)
  metaQueue.delete(address)
  metaRetries.delete(address)
  metaIncomplete.delete(address)
  await update($, viewA, v => {
    const cur = v ?? VIEW0
    return {
      ...cur,
      peeks: cur.peeks.filter(p => p !== address),
      confirm: cur.confirm === address ? null : cur.confirm,
    }
  })
  await appendRemoval($, name, opts.by)
  if (!opts.silentSay) {
    say($, opts.by === 'claude' ? `Claude ended ${name}` : `Removed ${name}`)
  }
  return name
}

/** Dismisses a Claude subagent from the sidebar, logs removal, and flashes a notice. */
async function dismissSubAgent(
  $: $T,
  sub: SubAgent,
  opts: { by: 'user' | 'claude'; silentSay?: boolean },
): Promise<string> {
  const id = SUB + sub.id
  await update($, subsA, all => {
    const next = { ...(all ?? {}) }
    delete next[sub.id]
    subsNow = next as Record<string, SubAgent>
    return next
  })
  await update($, streamsA, all => {
    if (!all || !(sub.id in all)) return all ?? {}
    const next = { ...all }
    delete next[sub.id]
    return next
  })
  await update($, viewA, v => {
    const cur = v ?? VIEW0
    return {
      ...cur,
      peeks: cur.peeks.filter(p => p !== id),
      confirm: cur.confirm === id ? null : cur.confirm,
    }
  })
  await appendRemoval($, sub.name, opts.by)
  if (!opts.silentSay) {
    say($, opts.by === 'claude' ? `Claude ended ${sub.name}` : `Removed ${sub.name}`)
  }
  return sub.name
}

/** The band's agents at its last draw: its grow-in plays only when this changes. */

const metaAt = new Map<string, number>()
const metaQueue = new Set<string>()
const metaRetries = new Map<string, number>()
const metaIncomplete = new Set<string>()
let isMetaRunning = false
let isMetaTicking = false

function isMetaComplete(m: AgentMeta): boolean {
  return Boolean(m.model && m.effort && m.mode)
}

/** Reads model, effort and mode from argv and the agent's own footer: queued, one `hc read` at a time, at most every 10 s per agent. */
function wantMeta($: $T, addresses: readonly string[], resetRetries = false) {
  for (const a of addresses) {
    if (resetRetries) metaRetries.delete(a)
    metaQueue.add(a)
  }
  if (!isMetaRunning) void drainMeta($).catch(() => undefined)
}

/** Retries incomplete meta reads every 15 s (up to 8 tries) and refreshes live Herdr agents every 2 minutes. */
async function tickMeta($: $T) {
  if (isMetaRunning || isMetaTicking) return
  const agents = Object.values(live.agents)
  if (agents.length === 0) return
  isMetaTicking = true
  try {
    const now = await $.clock.now()
    if (isMetaRunning) return
    const due: string[] = []
    for (const a of agents) {
      if (a.state === 'finished') {
        metaIncomplete.delete(a.address)
        metaRetries.delete(a.address)
        continue
      }
      if (a.kind !== 'claude' && a.kind !== 'gemini') continue
      if (!mineNow.has(a.address) && !isAgent(a)) continue
      const last = metaAt.get(a.address)
      if (metaIncomplete.has(a.address)) {
        const tries = metaRetries.get(a.address) ?? 0
        if (tries < META_RETRY_MAX && (last === undefined || now - last >= META_RETRY_MS)) {
          metaRetries.set(a.address, tries + 1)
          due.push(a.address)
          continue
        }
      }
      if (last !== undefined && now - last >= META_REFRESH_MS) {
        due.push(a.address)
      }
    }
    if (due.length > 0) wantMeta($, due)
  } finally {
    isMetaTicking = false
  }
}

async function drainMeta($: $T) {
  isMetaRunning = true
  try {
    for (const address of metaQueue) {
      metaQueue.delete(address)
      const agent = live.agents[address]
      if (!agent || agent.state === 'finished') {
        metaIncomplete.delete(address)
        metaRetries.delete(address)
        continue
      }
      const now = await $.clock.now()
      const prev = metaAt.get(address)
      if (prev !== undefined && now - prev < META_GAP_MS) continue
      metaAt.set(address, now)
      const out = await sh($, [hc, 'read', address, '--lines', String(META_LINES)], 8000)
      const screen = out && out.exitCode === 0 ? out.stdout : ''
      let merged: AgentMeta = EMPTY_META
      await update($, metaA, all => {
        const known = all?.[address] ?? EMPTY_META
        // argv first, then what we knew, then the newest screen: a mode changed mid-session beats the launch flag.
        const next = mergeMeta(metaFromArgv(agent.argv, agent.kind), known, metaFromScreen(screen, agent.kind))
        merged = next
        return { ...(all ?? {}), [address]: next }
      })
      if (isMetaComplete(merged) || (agent.kind !== 'claude' && agent.kind !== 'gemini')) {
        metaIncomplete.delete(address)
      } else {
        metaIncomplete.add(address)
      }
    }
  } finally {
    isMetaRunning = false
  }
}

/** Applies lines one by one, so a snapshot and its events, or finished + removed, never hide a transition. */
async function applyLines($: $T, lines: readonly string[]) {
  const mine = new Set(await read($, mineA))
  const labelled: string[] = []
  const found: Transition[] = []
  const changedMeta = new Set<string>()
  let isChanged = false
  for (const line of lines) {
    const before = live
    const after = applyLine(before, line)
    if (after === before) continue
    isChanged = true
    live = after
    // Rehydrate: anything Herdr labels as this session's is ours.
    for (const a of Object.values(after.agents)) {
      if (sessionId && a.labels[LABEL] === sessionId && !mine.has(a.address) && !quiet.has(a.address)) {
        mine.add(a.address)
        labelled.push(a.address)
      }
    }
    for (const a of Object.values(after.agents)) {
      const was = before.agents[a.address]
      const isNowAgent = !was || was.statusMs !== a.statusMs || (!isAgent(was) && isAgent(a))
      if ((mine.has(a.address) || isAgent(a)) && isNowAgent) changedMeta.add(a.address)
    }
    if (!before.isSynced) continue // the very first snapshot is history, not news
    for (const address of mine) {
      const agent = after.agents[address]
      if (!agent) {
        dropPendingWakesFor(address)
        continue
      }
      if (agent.status?.state === 'working') {
        for (const k of wokenKeys) {
          if (k.startsWith(`${address}:`)) wokenKeys.delete(k)
        }
      }
      const t = transitionOf(before.agents[address], agent)
      if (t) found.push(t)
    }
  }
  if (!isChanged) return
  if (labelled.length > 0) await update($, mineA, list => uniq([...(list ?? []), ...labelled]))
  await update($, fleetA, () => live)
  await update($, connA, () => 'ok')
  for (const t of found) void announce($, t).catch(() => undefined) // an unload mid-wait is not an error
  mineNow = new Set(mine)
  if (changedMeta.size > 0) wantMeta($, [...changedMeta], true)
  void dealShapes($).catch(() => undefined)
}

/** Follows `hc events --json` for the session's life, reconnecting with backoff. */
async function follow($: $T) {
  let backoff = 1000
  let isFirst = true
  for (;;) {
    const hasHc = await locateTools($, !isFirst)
    isFirst = false
    if (!hasHc) {
      await update($, connA, () => 'missing')
      return // no reconnect loop when Herdr is not installed
    }
    await update($, connA, () => 'connecting')
    // `live` is kept: the reconnect snapshot is compared with it, so nothing that changed while offline is lost.
    let buffer = ''
    try {
      const stream = $.process.spawn({ argv: [hc, 'events', '--json'] })
      for await (const piece of stream) {
        if (piece.stream !== 'stdout') continue
        buffer += piece.text
        const parts = buffer.split('\n')
        buffer = parts.pop() ?? ''
        const lines = parts.filter(l => l.trim().length > 0)
        if (lines.length > 0) {
          backoff = 1000
          await applyLines($, lines)
        }
      }
    } catch {
      // fall through to reconnect
    }
    await update($, connA, () => 'offline')
    await $.clock.sleep(backoff)
    backoff = Math.min(backoff * 2, 30_000)
  }
}

let isReading = false

async function refreshTails($: $T) {
  if (isReading) return
  isReading = true
  try {
    const view = await read($, viewA)
    const gone = view.peeks.filter(a => !isSubAddress(a) && live.isSynced && !live.agents[a])
    if (gone.length > 0) await update($, viewA, v => ({ ...(v ?? VIEW0), peeks: (v ?? VIEW0).peeks.filter(p => !gone.includes(p)) }))
    const blocked = Object.values(live.agents)
      .filter(a => a.state !== 'finished' && a.status?.state === 'blocked')
      .map(a => a.address)
    const targets = uniq([...view.peeks.filter(a => !isSubAddress(a) && !gone.includes(a)), ...blocked])
    for (const address of targets) {
      const out = await sh($, [hc, 'read', address, '--lines', String(TAIL_LINES * 3)], 8000)
      if (!out || out.exitCode !== 0) continue // keep the last good tail
      const isAsking = live.agents[address]?.status?.state === 'blocked'
      const lines = out.stdout
        .replace(/\s+$/, '')
        .split('\n')
        // A prompt keeps one blank line per gap: that gap is what separates its choices from the help text under them.
        .filter((l, i, all) => (isAsking ? l.trim().length > 0 || (all[i - 1] ?? '').trim().length > 0 : l.trim().length > 0 && !isChrome(l)))
        .slice(-TAIL_LINES)
      await update($, tailsA, tails => ({ ...(tails ?? {}), [address]: lines.join('\n') }))
    }
  } finally {
    isReading = false
  }
}

/** Focuses the agent in the Herdr app, starting the app first when its window is not running. */
async function openInHerdr($: $T, address: string, surface: string | undefined) {
  if (herdrApp) {
    const app = herdrApp
    const focus = async () => {
      for (const action of ['agent.focus', 'terminal.peek']) {
        const ran = await sh($, [app, 'do', action, '--terminal', address])
        if (ran && ran.exitCode === 0) return true
      }
      return false
    }
    if (await focus()) return
    const up = await sh($, [app, 'status'], 4000)
    if (!up || up.exitCode !== 0) {
      say($, 'opening Herdr…')
      const launched = await sh($, ['/usr/bin/open', '-a', 'Herdr'], 10_000)
      if (launched && launched.exitCode === 0) {
        for (let i = 0; i < 24; i++) {
          await $.clock.sleep(500)
          const ok = await sh($, [app, 'status'], 3000)
          if (ok && ok.exitCode === 0) break
        }
        if (await focus()) return
      }
    }
  }
  const attach = `hc attach ${address}`
  await $.ui
    .copy({ text: attach, surface: surface as never })
    .catch(() => undefined)
  say($, `couldn't open Herdr: answer in Live here, or run ${attach} (copied)`)
}

function bashStdout(result: unknown): string {
  if (typeof result === 'string') return result
  if (result && typeof result === 'object') {
    const r = result as Record<string, unknown>
    if (typeof r.stdout === 'string') return r.stdout
  }
  return ''
}

/** Addresses `hc run` printed: its JSON, or `<addr> started` in a terminal. */
function startedBy(stdout: string): string[] {
  const fromJson = parseHcRunOutput(stdout).map(s => s.address)
  const fromText = [...stdout.matchAll(/(?:^|\s)((?:[\w.-]+\/)?t[0-9a-z]+) started\b/g)].map(m => m[1] ?? '')
  return uniq([...fromJson, ...fromText].filter(a => a.length > 0))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command
      .register({ name: 'agents-hub', description: 'Open the Agents Hub sidebar', immediate: true })
      .catch(() => say($, 'the /agents-hub command is taken; the sidebar still opens on its own'))
    await $.tool
      .register({
        name: 'end_agent',
        description:
          'End one or more idle, done, or exited agents belonging to this session (by name or address; pass `name` for one or `names` for several). Each agent is judged independently: working, blocked, or other sessions\' agents are refused without blocking the rest, and the result lists which were ended and which were refused.',
        inputSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, names: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
        isDestructive: true,
        isDeferred: false,
      })
      .catch(() => undefined)
    const started = await next(e)
    const env = await $.process.hookEnv().catch(() => ({}) as Record<string, string>)
    sessionId = env.CLAUDE_CODE_SESSION_ID ?? ''
    toolsReady = null
    agy = null
    sq = {}
    sFlight = null
    quiet.clear()
    clearWakeQueue()
    wokenKeys.clear()
    wakeCount = 0
    lastWake = 0
    isWaking = false
    copiedAt.clear()
    liveDrafts.clear()
    metaAt.clear()
    metaQueue.clear()
    metaRetries.clear()
    metaIncomplete.clear()
    void follow($).catch(() => undefined) // first: nothing below may keep the tracker from starting
    void refreshClaudeUsage($).catch(() => undefined)
    void refreshAgyQuota($).catch(() => undefined)
    $.clock.every(PEEK_MS, () => void Promise.all([refreshTails($), tickMeta($)]).catch(() => undefined))
    $.clock.every(30_000, () => update($, tickA, n => (n ?? 0) + 1))
    $.clock.every(AGY_QUOTA_MS, () => refreshAgyQuota($))
    subsNow = (await read($, subsA)) as Record<string, SubAgent>
    $.clock.every(SUB_POLL_MS, () => pollSubs($))
    if ((await read($, mineA)).length > 0) {
      paneOpened = true
      void $.ui.open({ id: PANE, title: TITLE })
    }
    return started
  })

  on('session.measure', async ($, e, next) => {
    try {
      if (Array.isArray(e.rateLimits) && e.rateLimits.length > 0) {
        const now = await $.clock.now()
        const nextClaude = claudeQuota(e.rateLimits, now)
        await update($, quotaA, prev => ({ ...(prev ?? QUOTA0), claude: nextClaude }))
      }
    } catch {
      // never interfere with session.measure
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.state', async ($, e, next) => {
    const res = await next(e)
    if (e.status === 'idle' && pendingWakes.length > 0) void tryWake($).catch(() => undefined)
    return res
  }).catch(($, e, next) => next(e))

  on('prompt.submit', ($, e, next) => {
    if (e.origin?.kind === 'composer' || e.origin?.kind === 'bridge') {
      wakeCount = 0
      clearWakeQueue()
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'agents-hub' }, async $ => {
    paneOpened = true
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    if (!opened.isPlaced) {
      return { text: `Couldn't open the Agents Hub sidebar (${opened.reason}).`, isTextDisplayOnly: true }
    }
    return { text: 'Opened the Agents Hub sidebar.', isTextDisplayOnly: true }
  }).catch(() => ({ text: "Couldn't open the Agents Hub sidebar.", isTextDisplayOnly: true }))

  on('tool.run', { tool: 'mcp__agents-hub__end_agent' }, async ($, e) => {
    const asNames = (v: unknown) => (Array.isArray(v) ? v : [v]).filter((n): n is string => typeof n === 'string')
    const queries = uniq([...asNames(e.name), ...(Array.isArray(e.names) ? asNames(e.names) : [])].map(n => n.trim()).filter(n => n.length > 0))
    if (queries.length === 0) return { deny: 'Missing agent name or address.' }
    const fleet = await read($, fleetA)
    const mine = new Set(await read($, mineA))
    const subs = (await read($, subsA)) as Record<string, SubAgent>
    const ownHerdr = Object.values(fleet.agents).filter(a => mine.has(a.address))
    const subList = Object.values(subs)

    // Each agent is judged on its own: one refusal never blocks the others.
    const endOne = async (query: string): Promise<{ ok: boolean; text: string }> => {
      const matchedOwnHerdr =
        ownHerdr.find(a => a.address === query) ?? ownHerdr.find(a => a.name === query || displayName(a) === query)
      if (matchedOwnHerdr) {
        const g = groupOf(matchedOwnHerdr)
        if (matchedOwnHerdr.state !== 'finished' && (g === 'working' || g === 'needs-you')) {
          const why = g === 'needs-you' ? 'is blocked' : 'is still working'
          return { ok: false, text: `${displayName(matchedOwnHerdr)} ${why}: ask the person, or interrupt it first.` }
        }
        const name = await removeHerdrAgent($, matchedOwnHerdr.address, { by: 'claude' })
        return { ok: true, text: `Ended ${name} (${matchedOwnHerdr.address}).` }
      }

      const matchedSub =
        subList.find(s => s.id === query || SUB + s.id === query) ?? subList.find(s => s.name === query)
      if (matchedSub) {
        const g = subGroup(matchedSub)
        if (g === 'working' || g === 'needs-you') {
          const why = g === 'needs-you' ? 'is blocked' : 'is still working'
          return { ok: false, text: `${matchedSub.name} ${why}: ask the person, or interrupt it first.` }
        }
        const name = await dismissSubAgent($, matchedSub, { by: 'claude' })
        return { ok: true, text: `Ended ${name}.` }
      }

      const foreignHerdr = Object.values(fleet.agents).find(
        a => !mine.has(a.address) && (a.address === query || a.name === query || displayName(a) === query),
      )
      if (foreignHerdr) {
        return {
          ok: false,
          text: `${displayName(foreignHerdr)} was not started by this session: cannot end another session's agent.`,
        }
      }
      return { ok: false, text: `No agent "${query}" found in this session.` }
    }

    const results: { ok: boolean; text: string }[] = []
    for (const q of queries) results.push(await endOne(q))
    const lines =
      queries.length === 1
        ? results.map(r => r.text)
        : [
            ...results.filter(r => r.ok).map(r => `Ended: ${r.text.replace(/^Ended /, '')}`),
            ...results.filter(r => !r.ok).map(r => `Refused: ${r.text}`),
          ]
    const text = lines.join('\n')
    if (!results.some(r => r.ok)) return { deny: text }
    return { result: text, content: [{ type: 'text' as const, text }] }
  }).catch(() => ({ deny: "Couldn't end agent." }))

  // Attribution: a Bash call that runs `hc run` hands us the new terminals' addresses.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    endedBy(e.command).forEach(a => quiet.add(a))
    if (!mentionsHcRun(e.command)) return next(e)
    // Only terminals this call creates count, not older ones a trailing `hc ls` prints.
    const known = new Set(Object.keys(live.agents))
    const startedAt = await $.clock.now()
    const ran = await next(e)
    if (ran.deny !== undefined) return ran
    const isNew = (address: string) => {
      const agent = live.agents[address]
      return !known.has(address) || (agent !== undefined && agent.createdMs >= startedAt - CREATED_GRACE_MS)
    }
    const started = startedBy(bashStdout(ran.result)).filter(isNew)
    if (started.length > 0) {
      await update($, callsA, calls => ({ ...(calls ?? {}), [e.tool_use_id]: started }))
      await adopt($, started)
    }
    return ran
  }).catch(($, e, next) => next(e)) // never break a Bash call: hand the result on untouched

  // Claude Code subagents: a spawn adds a card at once; the report closes it.
  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    try {
      if (started.deny === undefined && started.agentId) {
        const id = started.agentId
        const now = await $.clock.now()
        await putSub($, id, prev => prev ?? subFromSpawn(id, e.description, e.subagentType, started.model ?? null, now))
        void dealShapes($).catch(() => undefined)
        if (!paneOpened) {
          paneOpened = true
          void $.ui.open({ id: PANE, title: TITLE })
        }
      }
    } catch {
      // tracking never gets in the way of the spawn
    }
    return started
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const reported = await next(e)
    try {
      const now = await $.clock.now()
      await putSub($, e.agentId, prev => (prev ? subReported(prev, e.status, now) : undefined))
    } catch {
      // the report reaches Claude untouched either way
    }
    return reported
  }).catch(($, e, next) => next(e))

  // A subagent's tool calls feed its Live log (they carry its agentId).
  on('tool.call', async ($, e, next) => {
    const agentId = (e as { agentId?: string }).agentId
    if (agentId && subsNow[agentId]) {
      const text = activityText(e.tool, e as unknown as Record<string, unknown>)
      void $.clock
        .now()
        .then(at => putSub($, agentId, prev => (prev ? { ...prev, activity: pushActivity(prev.activity, { at, tool: e.tool, text }) } : undefined)))
        .catch(() => undefined)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // A subagent's streamed text feeds its Live preview above the tool-call log.
  on('turn.step', async function* ($, e, next) {
    const agentId = e.agentId
    if (!agentId) return yield* next(e)
    const s = next(e)
    let first = true
    for await (const c of s) {
      yield c
      if (c.kind === 'text' && c.text) {
        const p = (sq[agentId] ??= { turn: false, text: '' })
        if (first) {
          p.turn = true
          first = false
        }
        p.text += c.text
        void flushStreams($)
      }
    }
    const res = await s.result
    await flushStreams($)
    return res
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text, Button, Input } = els
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? els.Svg : undefined
    const fleet = await read($, fleetA)
    const conn = await read($, connA)
    const mine = new Set(await read($, mineA))
    const seen = new Set(await read($, seenA))
    const view = await read($, viewA)
    const tails = await read($, tailsA)
    const metas = await read($, metaA)
    const shapes = await read($, shapesA)
    const subs = (await read($, subsA)) as Record<string, SubAgent>
    const streams = await read($, streamsA)
    const quota = await read($, quotaA)
    const removals = await read($, removalsA)
    await read($, tickA) // redraw elapsed times on the timer
    const now = await $.clock.now()

    // Every coding agent Herdr knows, plus this session's Herdr terminals and Claude subagents.
    const subAgents = Object.values(subs).map(subAsAgent)
    const everything = [...Object.values(fleet.agents), ...subAgents]
    const all = everything.filter(a => mine.has(a.address) || isAgent(a) || isSubAddress(a.address))
    const own = all.filter(a => mine.has(a.address) || isSubAddress(a.address))
    const shown = sortAgents(view.scope === 'all' ? all : own)
    // Live agents only: a crash in another chat is that chat's to clear, not a standing alert in this one.
    const othersNeedYou = all.filter(
      a => a.state !== 'finished' && groupOf(a) === 'needs-you' && !mine.has(a.address) && !isSubAddress(a.address),
    ).length
    const counts = summarize(shown)
    const setView = (fn: (v: ViewState) => ViewState) => update($, viewA, v => fn(v ?? VIEW0))

    const connText: Record<Conn, [string, string]> = {
      ok: ['●', 'success'],
      connecting: ['●', 'warning'],
      offline: ['● reconnecting', 'warning'],
      missing: ['● hc not found', 'error'],
    }

    const pet = (a: Agent, size: number) => {
      const shape = shapes[a.address] ?? shapeFor(displayName(a))
      const state = petStateOf(a, seen.has(a.address))
      if (Svg) {
        return (
          <Svg
            key={`pet-${a.address}`}
            source={petSvg({ shape, kind: a.kind, state, phaseMs: phaseFor(displayName(a)), size })}
            alt={`${displayName(a)}: ${state}`}
            width={size}
            height={size}
          />
        )
      }
      const g = petGlyph(shape, a.kind, state, 0)
      const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
      return (
        <Text>
          <Text color={hex(g.colors[0])}>{g.cells[0]}</Text>
          <Text color={hex(g.colors[1])}>{g.cells[1]}</Text>
        </Text>
      )
    }

    const hairline = (key: string) => (
      <Box key={key} flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
        {Svg ? (
          <Svg key={`svg-${key}`} source={HAIRLINE_SVG} alt="─" height={1} />
        ) : (
          <Text dimColor wrap="clip">
            {'─'.repeat(48)}
          </Text>
        )}
      </Box>
    )

    // Widget: the minimized glance.
    if (e.props.placement === 'widget') {
      const urgent = shown.find(a => groupOf(a) === 'needs-you')
      return (
        <Box flexDirection="column">
          <Text>{summaryText(counts)}</Text>
          {urgent && (
            <Text dimColor wrap="truncate-end">
              {displayName(urgent)}: {isFailedExit(urgent) ? describeExit(urgent) : (urgent.status?.msg ?? 'needs you')}
            </Text>
          )}
        </Box>
      )
    }

    // The desktop sizes an Svg by its own markup, not its slot: give full-width bands the body's width in pixels
    // (about 8.85px a column on desktop, measured; the clipping Box trims any overshoot).
    const barPx = Math.max(120, Math.round((typeof e.props.bodyColumns === 'number' ? e.props.bodyColumns : 40) * 8.85))
    // Working-card bottom sweep sits inside the card's 1px round border (outer card Box has padding={0}).
    const sweepPx = Math.max(116, barPx - 2)

    const card = (a: Agent) => {
      const id = a.address
      const sub = isSubAddress(id) ? subs[id.slice(SUB.length)] : undefined
      const isSub = sub !== undefined
      const isMine = mine.has(id) || isSub
      const group = groupOf(a)
      const isFinished = a.state === 'finished'
      const isBlocked = !isFinished && a.status?.state === 'blocked'
      const isFailed = isFailedExit(a)
      const isError = isFailed || (!isFinished && a.status?.state === 'error')
      const isBusy = !isFinished && (group === 'working' || group === 'needs-you')
      const workProvider: WorkProvider | null =
        group === 'working' && (a.kind === 'claude' || a.kind === 'gemini') ? a.kind : null
      const workStyle = workProvider && Svg ? WORK_STYLE[workProvider] : null
      const needsConfirm = isBusy || !isMine
      const isConfirming = view.confirm === id
      const isPeek = view.peeks.includes(id)
      const age = formatElapsed(Math.max(0, (a.finishedMs ?? now) - a.createdMs))
      const msg = sub
        ? subStatusLine(sub)
        : isFinished
        ? `${describeExit(a)}${a.status?.msg ? ` · ${a.status.msg}` : ''}`
        : (a.status?.msg ?? (a.status ? a.status.state : 'starting'))
      const line = plainLine(msg)
      const tag = stateTag(a, seen.has(id))
      const choices = isBlocked && !isFinished ? parseBlockedChoices(tails[id] ?? '') : []
      const attachCmd = `hc attach ${id}`
      const isCopied = now - (copiedAt.get(id) ?? -Infinity) < COPY_FLASH_MS
      const sendKey = async (...keys: string[]) => {
        await sh($, [hc, 'keys', id, ...keys])
        await $.clock.sleep(150)
        await refreshTails($)
      }
      const pressChoice = async (c: BlockedChoice) => {
        if (c.kind === 'number') {
          await sendKey(c.digit ?? '')
          return
        }
        const cur = live.agents[id]
        if (!cur || cur.state === 'finished' || cur.status?.state !== 'blocked') {
          $.ui.toast('Prompt changed — open Live to answer')
          return
        }
        const out = await sh($, [hc, 'read', id, '--lines', String(TAIL_LINES * 3)], 8000)
        const nowAgent = live.agents[id]
        if (!out || out.exitCode !== 0 || !nowAgent || nowAgent.state === 'finished' || nowAgent.status?.state !== 'blocked') {
          $.ui.toast('Prompt changed — open Live to answer')
          return
        }
        const fresh = parseBlockedChoices(out.stdout)
        const target = fresh.find(x => x.kind === 'arrow' && x.text === c.text)
        const marked = fresh.find(x => x.kind === 'arrow' && x.isMarked)
        if (!target || !marked) {
          $.ui.toast('Prompt changed — open Live to answer')
          return
        }
        const offset = target.index - marked.index
        const keys =
          offset === 0
            ? ['enter']
            : [...Array<string>(Math.abs(offset)).fill(offset > 0 ? 'down' : 'up'), 'enter']
        await sendKey(...keys)
      }
      const sendLiveText = async (rawText: string) => {
        const text = rawText.trim()
        if (text.length === 0) return
        liveDrafts.delete(id)
        await update($, tickA, n => (n ?? 0) + 1)
        // You typed this into a waiting prompt yourself: --force lets it reach the dialog.
        const args = live.agents[id]?.status?.state === 'blocked' ? ['--force'] : []
        const ran = await sh($, [hc, 'send', ...args, id, '--', text], 70_000)
        if (!ran || ran.exitCode !== 0) say($, `couldn't send to ${displayName(a)}`)
        await $.clock.sleep(150)
        await refreshTails($)
      }
      const onCopyAttach = async (p: { surface: typeof e.surface }) => {
        await $.ui.copy({ text: attachCmd, surface: p.surface }).catch(() => undefined)
        const at = await $.clock.now()
        copiedAt.set(id, at)
        await update($, tickA, n => (n ?? 0) + 1)
        void (async () => {
          await $.clock.sleep(COPY_FLASH_MS + 50)
          if (copiedAt.get(id) === at) {
            copiedAt.delete(id)
            await update($, tickA, n => (n ?? 0) + 1)
          }
        })().catch(() => undefined)
      }
      const togglePeek = async () => {
        await setView(v => ({
          ...v,
          peeks: v.peeks.includes(id) ? v.peeks.filter(p => p !== id) : [...v.peeks, id],
        }))
        if (!isPeek) {
          await update($, seenA, list => uniq([...(list ?? []), id]))
          if (!isSub) void refreshTails($)
        }
      }
      const chipLabel = isConfirming
        ? `Cancel ${isBusy ? 'stop' : 'remove'} ${displayName(a)}`
        : isBusy
        ? `Stop ${displayName(a)}`
        : isSub
        ? `Dismiss ${displayName(a)}`
        : `Remove ${displayName(a)}`
      const confirmTitle = sub
        ? `Stop ${displayName(a)}?`
        : isBusy
        ? `Stop & remove ${displayName(a)}?`
        : `Remove ${displayName(a)}?`
      const confirmDetail = sub
        ? 'Stops this subagent and dismisses its card.'
        : isFinished
        ? 'Started in another session. Runs hc rm.'
        : isMine
        ? 'Runs hc kill + hc rm. Terminal and scrollback will be deleted.'
        : 'Started in another session. Runs hc kill + hc rm.'
      const confirmBtnLabel = sub ? 'Stop' : isBusy ? 'Stop & remove' : 'Remove'
      const confirmPillW = sub ? 54 : isBusy ? 104 : 68
      const runConfirmedEnd = async () => {
        if (sub) {
          try {
            const res = await $.tool.call({ tool: 'TaskStop', task_id: sub.id })
            if (res && res.deny !== undefined) {
              say($, res.deny)
              await setView(v => ({ ...v, confirm: null }))
              return
            }
          } catch (err) {
            const reason = err instanceof Error ? err.message : "couldn't stop subagent"
            say($, reason)
            await setView(v => ({ ...v, confirm: null }))
            return
          }
          await dismissSubAgent($, sub, { by: 'user' })
          return
        }
        await removeHerdrAgent($, id, { by: 'user', nameHint: displayName(a) })
      }
      const liveToggle = Svg ? (
        <Button key={`peek-${id}`} plain label={isPeek ? 'Hide live' : 'Live'} onPress={togglePeek}>
          <Svg
            key={`live-pill-${id}`}
            source={isPeek ? LIVE_ON_SVG : LIVE_OFF_SVG}
            alt={isPeek ? '● Live' : 'Live'}
            width={isPeek ? LIVE_ON_W : LIVE_OFF_W}
            height={LIVE_PILL_H}
          />
        </Button>
      ) : (
        <Button key={`peek-${id}`} plain label={isPeek ? 'Hide live' : 'Live'} onPress={togglePeek}>
          <Text color={isPeek ? 'success' : undefined} weight={isPeek ? 'bold' : undefined} dimColor={!isPeek}>
            {isPeek ? '● Live' : 'Live'}
          </Text>
        </Button>
      )
      const cardHeader = (
        <Box flexDirection="row" gap={1} alignItems="flex-start">
          {pet(a, 32)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
            <Box flexDirection="row" gap={1} alignItems="center">
              <Text size="body" weight="bold" dimColor={isFinished && !isFailed} wrap="truncate-end">
                {displayName(a)}
              </Text>
              <Box
                key={`src-${id}`}
                paddingX={Svg ? 'xs' : undefined}
                backgroundColor={Svg ? TAG_BG : undefined}
                flexShrink={0}
              >
                <Text mono size="caption" dimColor>
                  {isSub ? 'claude' : `herdr · ${id}`}
                </Text>
              </Box>
              <Box flexGrow={1} />
              <Text mono size="caption" weight="bold" color={tag.color} dimColor={tag.dimColor}>
                {tag.text}
              </Text>
              <Text mono size="caption" dimColor tabular>
                {isFinished ? `ran ${age}` : age}
              </Text>
              <Button
                key={`end-${id}`}
                plain
                label={chipLabel}
                onPress={async () => {
                  if (needsConfirm) {
                    await setView(v => ({ ...v, confirm: v.confirm === id ? null : id, confirmIdle: false }))
                    return
                  }
                  if (sub) {
                    await dismissSubAgent($, sub, { by: 'user' })
                    return
                  }
                  await removeHerdrAgent($, id, { by: 'user', nameHint: displayName(a) })
                }}
              >
                {Svg ? (
                  <Svg
                    key={`end-svg-${id}`}
                    source={cornerChipSvg(isBusy ? 'stop' : 'x', isConfirming)}
                    alt={chipLabel}
                    width={18}
                    height={18}
                  />
                ) : (
                  <Text
                    color={isConfirming ? 'error' : isBusy ? 'warning' : undefined}
                    dimColor={!isConfirming && !isBusy}
                  >
                    {isBusy ? '■' : '×'}
                  </Text>
                )}
              </Button>
            </Box>
            {isBlocked && a.status?.kind ? (
              <Text size="footnote" wrap="truncate-end">
                <Text color="warning" weight="bold">
                  {capitalize(a.status.kind)}
                </Text>
                {` · ${line}`}
              </Text>
            ) : (
              <Text size="footnote" dimColor={isFinished && !isFailed} wrap="truncate-end">
                {line}
              </Text>
            )}
            <Text mono size="caption" dimColor wrap="truncate-end">
              {sub
                ? `Subagent · ${subMetaLine(sub) || sub.type} · ${formatTokens(sub.tokens)}`
                : metaLine(metas[id] ?? EMPTY_META) || KIND_LABEL[a.kind]}
            </Text>
          </Box>
        </Box>
      )
      const choiceButtons = choices.map((c, idx) => (
        <Button
          key={`choice-${id}-${c.kind === 'number' ? c.digit : c.index}`}
          variant={
            c.kind === 'arrow'
              ? c.isMarked
                ? 'primary'
                : 'secondary'
              : idx === 0
              ? 'primary'
              : 'secondary'
          }
          label={c.kind === 'number' ? `${c.digit} ${c.text}` : c.text}
          onPress={() => pressChoice(c)}
        />
      ))
      const cardActions = isConfirming ? (
        <Box
          key={`confirm-${id}`}
          flexDirection="column"
          gap="xs"
          paddingX={1}
          paddingY={1}
          borderStyle="round"
          borderColor="error"
          backgroundColor={Svg ? LIMIT_TINT_BG : undefined}
        >
          <Text size="footnote" weight="bold" color="error">
            {confirmTitle}
          </Text>
          <Text size="caption" dimColor>
            {confirmDetail}
          </Text>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Box flexGrow={1} />
            <Button
              key={`cancel-end-${id}`}
              label="Cancel"
              onPress={() => setView(v => ({ ...v, confirm: null }))}
            />
            {Svg ? (
              <Button key={`confirm-end-${id}`} plain label={confirmBtnLabel} onPress={runConfirmedEnd}>
                <Svg
                  key={`confirm-end-svg-${id}`}
                  source={redPillSvg(confirmBtnLabel, confirmPillW)}
                  alt={confirmBtnLabel}
                  width={confirmPillW}
                  height={24}
                />
              </Button>
            ) : (
              <Button key={`confirm-end-${id}`} label={confirmBtnLabel} onPress={runConfirmedEnd}>
                <Text color="error">{confirmBtnLabel}</Text>
              </Button>
            )}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="row" gap={1} alignItems="center" flexWrap="wrap">
          {isBlocked && !isPeek && choices.length > 0 ? choiceButtons : null}
          {isBlocked && !isPeek && choices.length === 0 ? (
            <Button key={`answer-${id}`} variant="primary" label="Answer" onPress={togglePeek} />
          ) : (
            liveToggle
          )}
          {!isMine && <Button key={`adopt-${id}`} label="Adopt" onPress={() => adopt($, [id])} />}
          {!isMine && (
            <Text key={`other-${id}`} size="caption" dimColor>
              other chat
            </Text>
          )}
          {!isSub && (
            <Button
              key={`open-${id}`}
              label="Open in Herdr ↗"
              onPress={p => openInHerdr($, id, p.surface)}
            />
          )}
          {sub && (
            <Button
              key={`open-${id}`}
              label="Open"
              onPress={async () => {
                const res = await $.ui
                  .view({ agentId: sub.id })
                  .catch(() => ({ deny: "couldn't open transcript" }))
                if (res && res.deny) say($, res.deny)
              }}
            />
          )}
        </Box>
      )
      const cardPeek = isPeek ? (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text size="caption" dimColor>
              {sub ? 'stream & tool calls' : `last ${TAIL_LINES} lines · ${Math.round(PEEK_MS / 1000)}s`}
            </Text>
            <Box flexGrow={1} />
            <Text mono size="caption" dimColor>
              {id}
            </Text>
          </Box>
          <Box flexDirection="column" paddingX={2} paddingY={1} gap={1} backgroundColor={PEEK_BG}>
            {sub && tailLines(streams[sub.id], STREAM_PREVIEW_LINES).length > 0 && (
              <Text mono size="caption" color={PEEK_FG} wrap="wrap">
                {tailLines(streams[sub.id], STREAM_PREVIEW_LINES)}
              </Text>
            )}
            <Text
              mono
              size="caption"
              color={PEEK_FG}
              dimColor={Boolean(sub && tailLines(streams[sub.id], STREAM_PREVIEW_LINES).length > 0)}
              wrap="truncate-end"
            >
              {sub ? liveLog(sub, TAIL_LINES) : (tails[id] ?? 'Reading…')}
            </Text>
          </Box>
          {choices.length > 0 && (
            <Box flexDirection="row" gap={1} flexWrap="wrap">
              {choiceButtons}
            </Box>
          )}
          {!isFinished && !isSub && isBlocked && choices.length === 0 && (
            <Box
              key={`attach-callout-${id}`}
              flexDirection="column"
              gap="xs"
              paddingX={1}
              paddingY={1}
              borderStyle="round"
              borderColor="warning"
            >
              <Text size="caption" weight="bold" color="warning">
                Terminal needs direct input — attach in your terminal:
              </Text>
              <Box flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
                <Box
                  paddingX={Svg ? 'xs' : undefined}
                  backgroundColor={Svg ? TAG_BG : undefined}
                  flexShrink={0}
                >
                  <Text mono size="caption">
                    {attachCmd}
                  </Text>
                </Box>
                <Box flexGrow={1} />
                <Button
                  key={`copy-${id}`}
                  plain
                  label={isCopied ? '✓ Copied' : 'Copy'}
                  onPress={onCopyAttach}
                >
                  <Text
                    size="caption"
                    color={isCopied ? 'success' : undefined}
                    weight={isCopied ? 'bold' : undefined}
                    dimColor={!isCopied}
                  >
                    {isCopied ? '✓ Copied' : 'Copy'}
                  </Text>
                </Button>
                <Button
                  key={`callout-open-${id}`}
                  label="Open in Herdr ↗"
                  onPress={p => openInHerdr($, id, p.surface)}
                />
              </Box>
            </Box>
          )}
          {!isFinished && !isSub && (
            <Box flexDirection="column" width="100%" alignItems="stretch">
              <Input
                key={`type-${id}`}
                placeholder={isBlocked ? `Type an answer to ${displayName(a)}` : `Type to ${displayName(a)}`}
                value={liveDrafts.get(id) ?? ''}
                submitLabel="↑"
                rows={2}
                onInput={text => {
                  liveDrafts.set(id, text)
                }}
                onSubmit={text => sendLiveText(text)}
              />
            </Box>
          )}
          {!isFinished && !isSub && !(isBlocked && choices.length === 0) && (
            <Box key={`attach-strip-${id}`} flexDirection="row" gap="xs" alignItems="center">
              <Text size="caption" dimColor>
                Need terminal?
              </Text>
              <Box
                paddingX={Svg ? 'xs' : undefined}
                backgroundColor={Svg ? TAG_BG : undefined}
                flexShrink={0}
              >
                <Text mono size="caption">
                  {attachCmd}
                </Text>
              </Box>
              <Box flexGrow={1} />
              <Button
                key={`copy-${id}`}
                variant="secondary"
                label={isCopied ? '✓ Copied' : 'Copy'}
                onPress={onCopyAttach}
              >
                <Text
                  size="caption"
                  color={isCopied ? 'success' : undefined}
                  weight={isCopied ? 'bold' : undefined}
                >
                  {isCopied ? '✓ Copied' : 'Copy'}
                </Text>
              </Button>
            </Box>
          )}
        </Box>
      ) : null
      if (workStyle && workProvider && Svg) {
        return (
          <Box
            key={`card-${id}`}
            flexDirection="column"
            padding={0}
            borderStyle="round"
            borderColor={isConfirming ? 'error' : workStyle.border}
            backgroundColor={workStyle.bg}
          >
            <Box flexDirection="column" paddingX={1} paddingTop={1} paddingBottom="xs" gap={1}>
              {cardHeader}
              {cardActions}
              {cardPeek}
            </Box>
            <Box key={`sweep-wrap-${id}`} width="100%" overflow="hidden">
              <Svg
                key={`sweep-${id}`}
                source={sweepSvg(workProvider, sweepPx, phaseFor(id))}
                alt={`${KIND_LABEL[a.kind]} working`}
                width={sweepPx}
                height={SWEEP_H}
              />
            </Box>
          </Box>
        )
      }
      return (
        <Box
          key={`card-${id}`}
          flexDirection="column"
          paddingX={1}
          paddingY={1}
          gap={1}
          borderStyle="round"
          borderColor={isConfirming ? 'error' : isBlocked ? 'warning' : isError ? 'error' : 'subtle'}
          backgroundColor={isBlocked && Svg ? NEEDS_TINT_BG : undefined}
        >
          {isBlocked && Svg && (
            <Svg key={`stripe-${id}`} source={HAZARD_STRIPE_SVG} alt="Needs you" height={4} />
          )}
          {cardHeader}
          {cardActions}
          {cardPeek}
        </Box>
      )
    }

    const groups = GROUP_ORDER.map(g => ({ g, list: shown.filter(a => groupOf(a) === g) })).filter(
      x => x.list.length > 0,
    )
    const finishedMine = shown.filter(a => groupOf(a) === 'finished' && (mine.has(a.address) || isSubAddress(a.address)))
    const summaryParts: { key: string; text: string; color?: 'warning'; weight?: 'bold'; dimColor?: boolean }[] = []
    if (counts['needs-you'] > 0) {
      summaryParts.push({ key: 'needs', text: `${counts['needs-you']} needs you`, color: 'warning', weight: 'bold' })
    }
    if (counts.working > 0) summaryParts.push({ key: 'active', text: `${counts.working} active` })
    if (counts.ready > 0) summaryParts.push({ key: 'idle', text: `${counts.ready} idle`, dimColor: true })
    if (counts.finished > 0) summaryParts.push({ key: 'finished', text: `${counts.finished} finished`, dimColor: true })

    const quotaBar = (key: string, w: QuotaWindow | null, hue: string) => {
      const left = w ? remainingPct(w) : null
      const pct = left === null ? null : 100 - left
      const sev = w ? severity(w) : 'unknown'
      const barColor = sev === 'out' ? 'error' : sev === 'low' ? 'warning' : hue
      if (Svg) {
        return (
          <Box key={key} width="100%" overflow="hidden">
            <Svg
              key={`svg-${key}`}
              source={quotaBarSvg(pct, sev, hue)}
              alt={pct !== null ? `${pct}% used` : 'unknown'}
              width={barPx}
              height={6}
            />
          </Box>
        )
      }
      const cols = typeof e.props.bodyColumns === 'number' ? e.props.bodyColumns : 40
      const cells = Math.max(8, cols - 4)
      if (pct === null) {
        return (
          <Box key={key} width="100%" overflow="hidden">
            <Text mono size="caption" dimColor wrap="clip">
              {'─'.repeat(cells)}
            </Text>
          </Box>
        )
      }
      const filled = Math.max(0, Math.min(cells, Math.round((pct / 100) * cells)))
      const empty = cells - filled
      return (
        <Box key={key} width="100%" overflow="hidden">
          <Text mono size="caption" wrap="clip">
            {filled > 0 && <Text color={barColor}>{'━'.repeat(filled)}</Text>}
            {empty > 0 && (
              <Text dimColor>
                {'─'.repeat(empty)}
              </Text>
            )}
          </Text>
        </Box>
      )
    }

    const quotaWindowRow = (key: string, label: string, w: QuotaWindow, hue: string) => {
      const left = remainingPct(w)
      const pct = left === null ? null : 100 - left
      const sev = severity(w)
      const sevColor = sev === 'out' ? 'error' : sev === 'low' ? 'warning' : undefined
      const reset = resetLabel(w, now)
      return (
        <Box key={key} flexDirection="column" gap="xs">
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text size="footnote">{label}</Text>
            <Box flexGrow={1} />
            {reset.length > 0 && (
              <Text size="footnote" dimColor tabular wrap="truncate-end">
                {reset}
              </Text>
            )}
            <Text size="footnote" color={sevColor} dimColor={pct === null} tabular>
              {pct !== null ? `${pct}% used` : '—'}
            </Text>
          </Box>
          {quotaBar(`bar-${key}`, w, hue)}
        </Box>
      )
    }

    const quotaProviderBlock = (
      label: string,
      keyPrefix: string,
      src: QuotaSource | null,
      sourceTag: string,
      hue: string,
    ) => {
      const tight = src ? tightest(src.windows) : null
      const age = ageText(src?.readAtMs ?? null, now)
      const windows: QuotaWindow[] = src?.windows ?? [
        { kind: '5h', usedPct: null, resetsAtMs: null },
        { kind: 'weekly', usedPct: null, resetsAtMs: null },
      ]
      const headRight = `${sourceTag} · ${age}${src?.error ? ` · ${src.error}` : ''}`
      return (
        <Box key={`qprov-${keyPrefix}`} flexDirection="column" gap={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text size="footnote" weight="semibold" dimColor={!tight}>
              {label}
            </Text>
            <Box flexGrow={1} />
            {headRight && (
              <Text mono size="caption" dimColor wrap="truncate-end">
                {headRight}
              </Text>
            )}
          </Box>
          {windows.map(w =>
            quotaWindowRow(`qwin-${keyPrefix}-${w.kind}`, w.kind === '5h' ? '5-hour limit' : 'Weekly', w, hue),
          )}
          {src &&
            src.extra.map((pool, pi) => (
              <Box key={`qextra-${keyPrefix}-${pi}`} flexDirection="column" gap="xs">
                <Text mono size="caption" dimColor>
                  {pool.label}
                </Text>
                {pool.windows.map(w =>
                  quotaWindowRow(
                    `qextra-win-${keyPrefix}-${pi}-${w.kind}`,
                    w.kind === '5h' ? '5-hour limit' : 'Weekly',
                    w,
                    hue,
                  ),
                )}
              </Box>
            ))}
        </Box>
      )
    }

    // Fill the pane so the quota sits at its foot: bodyRows is the room the surface gave the body.
    const bodyRows = e.props.scroll?.bodyRows ?? 0
    const fillRows: number | string = bodyRows > 0 ? bodyRows : '100%'
    const claudeSrc: QuotaSource | null = quota.claude
    const agySrc: QuotaSource | null = quota.antigravity
    const worstQuota = tightest([...(claudeSrc?.windows ?? []), ...(agySrc?.windows ?? [])])
    const worstSev = worstQuota ? severity(worstQuota) : 'unknown'
    const quotaHeaderColor = worstSev === 'out' ? 'error' : worstSev === 'low' ? 'warning' : undefined
    const limitNote = limitSentence(claudeSrc, agySrc, now)

    const quotaSection = (
      <Box key="quota-section" flexDirection="column" gap="xs">
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text
            mono
            size="caption"
            weight="bold"
            color={quotaHeaderColor}
            dimColor={quotaHeaderColor === undefined}
          >
            QUOTA
          </Text>
          {hairline('hr-quota')}
          <Button key="quota-refresh" plain dimColor label="Refresh" onPress={() => refreshQuota($)} />
        </Box>
        <Box flexDirection="column" gap={1}>
          {quotaProviderBlock('Claude', 'claude', claudeSrc, 'session', CLAUDE_HUE)}
          {agySrc && quotaProviderBlock('Antigravity', 'agy', agySrc, 'agy usage', AGY_HUE)}
          {limitNote && (
            <Box
              key="quota-limit-note"
              paddingX={1}
              borderStyle="round"
              borderColor="error"
              backgroundColor={Svg ? LIMIT_TINT_BG : undefined}
            >
              <Text size="footnote" color="error">
                {limitNote}
              </Text>
            </Box>
          )}
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1} minHeight={fillRows} justifyContent="space-between">
        <Box flexDirection="column" gap={1} overflowY="scroll" flexGrow={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text size="heading" weight="bold">
              {TITLE}
            </Text>
            <Text size="caption" color={connText[conn][1]}>
              {connText[conn][0]}
            </Text>
            <Box flexGrow={1} />
            {conn !== 'missing' && (
              <Box key="scope" flexDirection="row" gap="xs" alignItems="center" flexShrink={0}>
                {([
                  ['session', `This session ${own.length}`],
                  ['all', `All ${all.length}`],
                ] as const).map(([scope, label]) => (
                  <Button
                    key={`scope-${scope}`}
                    label={label}
                    variant={view.scope === scope ? 'primary' : 'secondary'}
                    onPress={() => setView(v => ({ ...v, scope, confirm: null, confirmIdle: false }))}
                  />
                ))}
              </Box>
            )}
          </Box>
          {view.scope === 'session' && othersNeedYou > 0 && (
            <Text key="scope-alert" size="caption" color="warning" wrap="truncate-end">
              ● {othersNeedYou} in other chats {othersNeedYou === 1 ? 'needs' : 'need'} you
            </Text>
          )}
          {conn === 'missing' ? (
            <Text size="footnote" dimColor>
              Install Herdr Core (hc) to track agents.
            </Text>
          ) : summaryParts.length === 0 ? (
            <Text size="footnote" dimColor>
              {summaryText(counts)}
            </Text>
          ) : (
            <Text size="footnote">
              {summaryParts.flatMap((p, i) => [
                ...(i > 0 ? [<Text key={`sep-${p.key}`} dimColor>{' · '}</Text>] : []),
                <Text key={`sum-${p.key}`} color={p.color} weight={p.weight} dimColor={p.dimColor}>
                  {p.text}
                </Text>,
              ])}
            </Text>
          )}
          {shown.length === 0 && conn !== 'missing' && (
            <Text size="footnote" dimColor>
              Herdr agents and Claude subagents show up here.
            </Text>
          )}
          {groups.map(({ g, list }) =>
            g === 'finished' ? (
              <Box key="grp-finished" flexDirection="column" gap={1}>
                <Box flexDirection="row" gap={1} alignItems="center">
                  <Button
                    key="finished-toggle"
                    plain
                    label={`${view.isFinishedOpen ? '▾' : '▸'} ${GROUP_LABEL.finished.toUpperCase()}`}
                    onPress={() => setView(v => ({ ...v, isFinishedOpen: !v.isFinishedOpen }))}
                  >
                    <Text mono size="caption" weight="bold" dimColor>
                      {`${view.isFinishedOpen ? '▾' : '▸'} ${GROUP_LABEL.finished.toUpperCase()}`}
                    </Text>
                  </Button>
                  <Text mono size="caption" dimColor>
                    {String(list.length)}
                  </Text>
                  {hairline('hr-finished')}
                  {finishedMine.length > 0 && (
                    <Button
                      key="clear-finished"
                      plain
                      dimColor
                      label="Clear finished"
                      onPress={async () => {
                        const curFleet = await read($, fleetA)
                        const curMine = new Set(await read($, mineA))
                        const curSubs = (await read($, subsA)) as Record<string, SubAgent>
                        let removed = 0
                        let lastName = ''
                        for (const target of finishedMine) {
                          if (isSubAddress(target.address)) {
                            const s = curSubs[target.address.slice(SUB.length)]
                            if (!s || subGroup(s) !== 'finished') continue
                            lastName = await dismissSubAgent($, s, { by: 'user', silentSay: true })
                            removed += 1
                            continue
                          }
                          if (!curMine.has(target.address)) continue
                          const cur = live.agents[target.address] ?? curFleet.agents[target.address]
                          if (!cur || groupOf(cur) !== 'finished') continue
                          lastName = await removeHerdrAgent($, target.address, {
                            by: 'user',
                            silentSay: true,
                            nameHint: displayName(cur),
                          })
                          removed += 1
                        }
                        if (removed === 1) say($, `Removed ${lastName}`)
                        else if (removed > 1) say($, `Removed ${removed} finished agents`)
                      }}
                    />
                  )}
                </Box>
                {view.isFinishedOpen && list.map(card)}
              </Box>
            ) : (
              <Box key={`grp-${g}`} flexDirection="column" gap={1}>
                <Box flexDirection="row" gap={1} alignItems="center">
                  <Text
                    mono
                    size="caption"
                    weight="bold"
                    color={g === 'needs-you' ? 'warning' : undefined}
                    dimColor={g !== 'needs-you'}
                  >
                    {GROUP_LABEL[g].toUpperCase()}
                  </Text>
                  <Text mono size="caption" dimColor>
                    {String(list.length)}
                  </Text>
                  {hairline(`hr-${g}`)}
                  {g === 'ready' &&
                    list.some(a => mine.has(a.address) || isSubAddress(a.address)) && (
                      <Button
                        key="end-all-idle"
                        plain
                        dimColor
                        label="End all idle"
                        onPress={() => setView(v => ({ ...v, confirmIdle: !v.confirmIdle, confirm: null }))}
                      />
                    )}
                </Box>
                {g === 'ready' &&
                  view.confirmIdle &&
                  (() => {
                    const idleMine = list.filter(a => mine.has(a.address) || isSubAddress(a.address))
                    if (idleMine.length === 0) return null
                    const count = idleMine.length
                    const endLabel = `End ${count}`
                    const endPillW = Math.max(54, endLabel.length * 8 + 18)
                    const runEndAllIdle = async () => {
                      await setView(v => ({ ...v, confirmIdle: false }))
                      const curFleet = await read($, fleetA)
                      const curMine = new Set(await read($, mineA))
                      const curSubs = (await read($, subsA)) as Record<string, SubAgent>
                      let removed = 0
                      let lastName = ''
                      for (const target of idleMine) {
                        if (isSubAddress(target.address)) {
                          const s = curSubs[target.address.slice(SUB.length)]
                          if (!s) continue
                          const sg = subGroup(s)
                          if (sg !== 'ready' && sg !== 'finished') continue
                          lastName = await dismissSubAgent($, s, { by: 'user', silentSay: true })
                          removed += 1
                          continue
                        }
                        if (!curMine.has(target.address)) continue
                        const cur = live.agents[target.address] ?? curFleet.agents[target.address]
                        if (!cur || groupOf(cur) !== 'ready') continue
                        lastName = await removeHerdrAgent($, target.address, {
                          by: 'user',
                          silentSay: true,
                          nameHint: displayName(cur),
                        })
                        removed += 1
                      }
                      if (removed === 1) say($, `Removed ${lastName}`)
                      else if (removed > 1) say($, `Removed ${removed} idle agents`)
                    }
                    return (
                      <Box
                        key="confirm-idle-box"
                        flexDirection="row"
                        gap={1}
                        alignItems="center"
                        paddingX={1}
                        paddingY={1}
                        borderStyle="round"
                        borderColor="error"
                        backgroundColor={Svg ? LIMIT_TINT_BG : undefined}
                      >
                        <Text size="footnote" weight="bold" color="error">
                          {`End ${count} idle ${count === 1 ? 'agent' : 'agents'}?`}
                        </Text>
                        <Box flexGrow={1} />
                        <Button
                          key="cancel-end-idle"
                          label="Cancel"
                          onPress={() => setView(v => ({ ...v, confirmIdle: false }))}
                        />
                        {Svg ? (
                          <Button key="confirm-end-idle" plain label={endLabel} onPress={runEndAllIdle}>
                            <Svg
                              key="confirm-end-idle-svg"
                              source={redPillSvg(endLabel, endPillW)}
                              alt={endLabel}
                              width={endPillW}
                              height={24}
                            />
                          </Button>
                        ) : (
                          <Button key="confirm-end-idle" label={endLabel} onPress={runEndAllIdle}>
                            <Text color="error">{endLabel}</Text>
                          </Button>
                        )}
                      </Box>
                    )
                  })()}
                {list.map(card)}
              </Box>
            ),
          )}
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text size="footnote" dimColor>
              Auto-wake this session
            </Text>
            <Box flexGrow={1} />
            <Button
              key="autowake"
              label={view.isAutoWake ? 'On' : 'Off'}
              variant={view.isAutoWake ? 'primary' : 'secondary'}
              onPress={() => {
                const nextAutoWake = !view.isAutoWake
                if (!nextAutoWake) clearWakeQueue()
                return setView(v => ({ ...v, isAutoWake: nextAutoWake }))
              }}
            />
          </Box>
          {removals.length > 0 && (
            <Box key="removals-log" flexDirection="column" gap="xs">
              {removals.map((r, i) => (
                <Text key={`rem-${r.at}-${i}`} mono size="caption" dimColor wrap="truncate-end">
                  {r.by === 'claude'
                    ? `${r.name} · ended by Claude · ${formatClock(r.at)}`
                    : `removed ${r.name} · ${formatClock(r.at)}`}
                </Text>
              ))}
            </Box>
          )}
        </Box>
        {quotaSection}
      </Box>
    )
  })

  // One line above the prompt while this session has agents.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const fleet = await read($, fleetA)
    const mine = new Set(await read($, mineA))
    const view = await read($, viewA)
    const subs = (await read($, subsA)) as Record<string, SubAgent>
    const own = [
      ...Object.values(fleet.agents).filter(a => mine.has(a.address)),
      ...Object.values(subs).map(subAsAgent),
    ]
    const live = own.filter(a => groupOf(a) !== 'finished')
    const flash = await read($, flashA)
    if (live.length === 0 && !flash) return next(e)
    // An agent that ended while one of these was around counts as done; older ones belong to earlier work.
    const since = Math.min(...live.map(a => a.createdMs))
    const list = own.filter(a => groupOf(a) !== 'finished' || (a.finishedMs ?? 0) >= since)
    const seen = new Set(await read($, seenA))
    const shapes = await read($, shapesA)
    const band = $.ui.resolve(e)
    const { Box, Text, Button } = band
    const Svg = e.surface !== 'terminal' && 'Svg' in band ? band.Svg : undefined
    const progress =
      live.length > 0
        ? progressOf(
            list.map(a => ({
              id: a.address,
              name: displayName(a),
              kind: a.kind,
              state: petStateOf(a, seen.has(a.address)),
            })),
          )
        : null
    const isPaused = view.isAutoWake && wakeCount >= MAX_AUTO_WAKES
    const paused = isPaused && (
      <Text key="paused" size="caption" dimColor>
        auto-wake paused
      </Text>
    )
    const openHub = () => {
      paneOpened = true
      return $.ui.open({ id: PANE, title: TITLE })
    }
    const row = () => {
      if (!progress) return null
      const hue = TONE_HEX[progress.tone]
      const count = `×${progress.total}`
      if (!Svg) {
        const cells = barCells(progress, 24)
        return (
          <Box flexDirection="row" gap={1}>
            <Text color={hue}>●</Text>
            <Text>
              <Text color={hue}>{cells.filled}</Text>
              <Text dimColor>{cells.rest}</Text>
            </Text>
            <Text>{progress.label}</Text>
            <Text dimColor>{count}</Text>
            {paused}
            <Box flexGrow={1} />
            <Button key="open-sidebar" plain label="Open ↗" onPress={openHub} />
          </Box>
        )
      }
      const { lead } = progress
      // Desktop sizes an Svg by its markup, not its slot: give the bar the room left beside the dot, pet, count and
      // button. The width is an estimate: the spacer takes up any slack, so the button stays at the right edge.
      const rowPx = (typeof e.props.bodyColumns === 'number' ? e.props.bodyColumns : 60) * 8.85
      const barPx = Math.max(140, Math.round(rowPx - 140 - (isPaused ? 110 : 0)))
      return (
        <Box flexDirection="row" gap={1} alignItems="center" width="100%">
          <Svg key="band-dot" source={dotSvg(progress.tone)} alt="" width={10} height={10} />
          <Box key="band" flexShrink={1} minWidth={0} overflow="hidden">
            <Svg key="band-svg" source={bandSvg(progress, barPx)} alt={progress.label} width={barPx} height={BAR_H} />
          </Box>
          <Box key="band-pet" flexShrink={0}>
            <Svg
              key="band-pet-svg"
              source={petSvg({
                shape: shapes[lead.id] ?? shapeFor(lead.name),
                kind: lead.kind,
                state: lead.state,
                phaseMs: phaseFor(lead.name),
                size: 24,
              })}
              alt={`${lead.name}: ${lead.state}`}
              width={24}
              height={24}
            />
          </Box>
          <Box key="band-count" flexShrink={0}>
            <Text dimColor tabular>
              {count}
            </Text>
          </Box>
          {paused}
          <Box flexGrow={1} />
          <Box key="band-open" flexShrink={0}>
            <Button key="open-sidebar" plain label="Open Agents Hub" onPress={openHub}>
              <Svg key="band-open-svg" source={OPEN_BUTTON_SVG} alt="Open Agents Hub" width={OPEN_W} height={OPEN_H} />
            </Button>
          </Box>
        </Box>
      )
    }
    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        {flash && (
          <Text key="flash" color="claude" wrap="truncate-end">
            ● {flash.text}
          </Text>
        )}
        {row()}
      </Box>
    )
  })

  // A live line under each `hc run` call in the transcript.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const calls = await read($, callsA)
    const started = calls[e.requestId]
    if (!started || started.length === 0) return next(e)
    const fleet = await read($, fleetA)
    const row = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        {started.map(address => {
          const a = fleet.agents[address]
          const state = a ? (a.status?.state ?? a.state) : 'starting'
          return (
            <Text key={`call-${address}`} dimColor>
              ⎿ {a ? displayName(a) : address} · {state}
              {a?.status?.msg ? ` · ${a.status.msg}` : ''}
            </Text>
          )
        })}
      </Box>
    )
  })
}
