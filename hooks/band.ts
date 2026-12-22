import type { AgentKind, PetState } from './types'

export type Sector = { id: string; name: string; kind: AgentKind; state: PetState }

const STATE_RANK: Record<PetState, number> = {
  'needs-you': 0,
  working: 1,
  done: 2,
  idle: 3,
  error: 4,
  finished: 5,
}

/** Order: needs-you, working, done, idle, error, finished; stable by name within a state. */
export function orderSectors(sectors: readonly Sector[]): Sector[] {
  return [...sectors].sort((a, b) => {
    const ra = STATE_RANK[a.state] ?? 6
    const rb = STATE_RANK[b.state] ?? 6
    if (ra !== rb) return ra - rb
    return a.name.localeCompare(b.name, 'en')
  })
}

function fmt(n: number): string {
  const rounded = Math.round(n * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function cleanName(name: string): string {
  let out = ''
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' '
    } else if (code >= 0x20 && code !== 0x7f) {
      out += name[i] ?? ''
    }
  }
  return out.trim()
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** The name cut to `maxChars` with an ellipsis, or '' when fewer than 4 characters fit. */
function fitName(rawName: string, maxChars: number): string {
  const cleaned = cleanName(rawName)
  if (!cleaned || maxChars < 4) return ''
  const chars = Array.from(cleaned)
  if (chars.length <= maxChars) return cleaned
  return `${chars.slice(0, maxChars - 1).join('').trimEnd()}…`
}

export type BandTone = 'needs-you' | 'error' | 'working' | 'done'

export type Progress = {
  /** Agents with nothing left to do, of all agents counted. */
  done: number
  total: number
  tone: BandTone
  /** The pill's words: who needs you, who failed, else "2 of 4 done". */
  label: string
  /** The agent the band's pet stands for: the most urgent one. */
  lead: Sector
  isMoving: boolean
}

/** What the band says about these agents; null when there are none to show. */
export function progressOf(sectors: readonly Sector[]): Progress | null {
  const ordered = orderSectors(sectors)
  const lead = ordered[0]
  if (!lead) return null
  const of = (state: PetState) => ordered.filter(s => s.state === state)
  const done = of('done').length + of('idle').length + of('finished').length
  const total = ordered.length
  const blocked = of('needs-you')
  const failed = of('error')
  const isMoving = of('working').length > 0
  const say = (list: Sector[], one: string, many: string) =>
    list.length === 1 ? `${fitName(list[0]!.name, 20) || list[0]!.id} ${one}` : `${list.length} ${many}`
  if (blocked.length > 0) {
    return { done, total, isMoving, tone: 'needs-you', label: say(blocked, 'needs you', 'need you'), lead }
  }
  if (failed.length > 0) {
    return { done, total, isMoving, tone: 'error', label: say(failed, 'hit an error', 'hit errors'), lead: failed[0]! }
  }
  return { done, total, isMoving, tone: done === total ? 'done' : 'working', label: `${done} of ${total} done`, lead }
}

export const TONE_HEX: Record<BandTone, string> = {
  'needs-you': '#EF9F27',
  error: '#F97066',
  working: '#D97757',
  done: '#6FBF73',
}
/** Pill text: dark enough to read on its tone. */
const TONE_INK: Record<BandTone, string> = {
  'needs-you': '#3A1F02',
  error: '#3D0A06',
  working: '#2A120A',
  done: '#0D2E10',
}

/** Height of the pixel bar in CSS pixels. */
export const BAR_H = 20
const CELL = 5
const PIXEL = 3.5
const PHASES = 6

/** Stable 0..1 noise for one cell, so a redraw never moves the pixels. */
function noise(x: number, y: number): number {
  let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h ^= h >>> 12
  return (h >>> 0) / 0x100000000
}

/**
 * The pixel bar: a track of small squares, dense up to the progress point and sparse after it, with the status pill
 * at that point. The squares flicker only while an agent works, and never with reduced motion.
 */
export function bandSvg(p: Progress, width: number): string {
  const w = Math.max(80, Math.round(width))
  const hue = TONE_HEX[p.tone]
  const pillW = Math.min(w, Math.round(Array.from(p.label).length * 6.2 + 26))
  const at = (w * p.done) / p.total
  const cx = fmt(Math.min(w - pillW / 2, Math.max(pillW / 2, at)))
  const paths: string[] = Array.from({ length: PHASES * 2 }, () => '')
  for (let x = 0; x * CELL + PIXEL <= w; x += 1) {
    for (let y = 0; y * CELL + PIXEL <= BAR_H; y += 1) {
      const isDone = x * CELL < at
      if (noise(x, y) > (isDone ? 0.5 : 0.12)) continue
      const phase = Math.floor(noise(x + 7919, y) * PHASES)
      paths[phase + (isDone ? 0 : PHASES)] += `M${x * CELL + 1} ${y * CELL + 0.75}h${PIXEL}v${PIXEL}h-${PIXEL}z`
    }
  }
  const pixels = paths
    .map((d, i) => {
      if (!d) return ''
      const phase = i % PHASES
      const rest = [0.9, 0.45, 0.7, 0.3, 0.8, 0.55][phase]!
      const style = p.isMoving ? ` class="px" style="animation-delay:-${fmt(phase * 0.43)}s"` : ''
      return `<g opacity="${i < PHASES ? 0.85 : 0.4}"><path${style} opacity="${rest}" d="${d}"/></g>`
    })
    .join('')
  const motion = p.isMoving
    ? '.px{animation:px 2.6s ease-in-out infinite}@keyframes px{0%,100%{opacity:.9}50%{opacity:.12}}' +
      '@media (prefers-reduced-motion: reduce){.px{animation:none}}'
    : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${BAR_H}" width="${w}" height="${BAR_H}">` +
    `<style>.tr{fill:#E8E6DC}@media (prefers-color-scheme: dark){.tr{fill:#2B2B29}}${motion}</style>` +
    `<clipPath id="ah-bar"><rect width="${w}" height="${BAR_H}" rx="${BAR_H / 2}"/></clipPath>` +
    `<g clip-path="url(#ah-bar)"><rect class="tr" width="${w}" height="${BAR_H}"/><g fill="${hue}">${pixels}</g></g>` +
    `<rect x="${fmt(Number(cx) - pillW / 2)}" width="${pillW}" height="${BAR_H}" rx="${BAR_H / 2}" fill="${hue}"/>` +
    `<text x="${cx}" y="14" text-anchor="middle" font-size="11" font-weight="600" fill="${TONE_INK[p.tone]}" ` +
    `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif">${escapeXml(p.label)}</text></svg>`
  )
}

/** The row's status dot. */
export function dotSvg(tone: BandTone): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10"><circle cx="5" cy="5" r="4.5" fill="${TONE_HEX[tone]}"/></svg>`
}

export const OPEN_W = 30
export const OPEN_H = 24
/** The band's open button: an arrow leaving a square, on a button face (a mod cannot put an icon on a native button). */
export const OPEN_BUTTON_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${OPEN_W} ${OPEN_H}" width="${OPEN_W}" height="${OPEN_H}">` +
  '<style>rect{fill:#E8E6DC}path{stroke:#3D3D3A}' +
  '@media (prefers-color-scheme: dark){rect{fill:#454542}path{stroke:#E8E6DC}}</style>' +
  `<rect width="${OPEN_W}" height="${OPEN_H}" rx="7"/>` +
  '<path transform="translate(7 4)" d="M12.5 9v3A1.5 1.5 0 0 1 11 13.5H4A1.5 1.5 0 0 1 2.5 12V5A1.5 1.5 0 0 1 4 3.5h3M9.5 2.5h4v4M13.5 2.5 7.5 8.5" ' +
  'fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** Terminal bar: `cols` cells, filled up to the progress point. */
export function barCells(p: Progress, cols: number): { filled: string; rest: string } {
  const total = Math.max(0, Math.floor(cols))
  const filled = Math.round((total * p.done) / p.total)
  return { filled: '▰'.repeat(filled), rest: '▱'.repeat(total - filled) }
}
