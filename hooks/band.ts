import type { AgentKind, PetState } from './types'

export type Sector = { id: string; name: string; kind: AgentKind; state: PetState }

/** Terminal fallback: coloured runs that together are exactly `cols` columns wide. */
export type Run = {
  text: string
  tone: 'working' | 'needs-you' | 'done' | 'idle' | 'error' | 'finished' | 'track'
}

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

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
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

function safeState(state: PetState): PetState {
  return Object.hasOwn(STATE_RANK, state) ? state : 'idle'
}

/** Height of the ledger band in CSS pixels; the width is always the slot's (100%). */
export const BAND_H = 16

/** Warm neutrals, one clay accent (reserved for needs-you). Classes: s* = stroke, f* = fill. */
const PALETTE_CSS =
  'text{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui}' +
  '.si{stroke:#3D3D3A}.sc{stroke:#D97757}.sr{stroke:#B42318}' +
  '.fi{fill:#3D3D3A}.fm{fill:#73726C}.fc{fill:#C6613F}.fr{fill:#B42318}' +
  '@media (prefers-color-scheme: dark){' +
  '.si{stroke:#E8E6DC}.sr{stroke:#F97066}' +
  '.fi{fill:#E8E6DC}.fm{fill:#A6A39A}.fc{fill:#E58B6B}.fr{fill:#F97066}}'

/**
 * Names are truncated for two assumed widths. The narrow cut shows by default; the wide cut
 * replaces it when the image itself is at least WIDE_W px wide (media queries inside an SVG image
 * see the image's own size). Without media query support the narrow cut is the safe fallback.
 */
const NARROW_W = 400
const WIDE_W = 640
const TIER_CSS = `.tw{display:none}@media (min-width:${WIDE_W}px){.tn{display:none}.tw{display:inline}}`

type Motion = { on: boolean; entrance: boolean }

function motionOf(opts?: { reducedMotion?: boolean; entrance?: boolean }): Motion {
  const on = opts?.reducedMotion !== true
  return { on, entrance: on && opts?.entrance !== false }
}

type Dash = { period: number; dash: number; dur: number }

/** One flat dash per working segment, sized to the segment and moving at ~60px/s. */
function dashFor(n: number): Dash {
  const cellW = 600 / Math.max(1, n)
  const period = Math.round(clamp(cellW * 1.5, 90, 360))
  const dash = Math.max(12, Math.round(period * 0.3))
  const dur = Math.round(clamp(period / 60, 2.2, 6) * 10) / 10
  return { period, dash, dur }
}

function motionCss(
  m: Motion,
  d: Dash,
  flags: { working: boolean; breathe: boolean },
): string {
  if (!m.on) return ''
  let css = ''
  if (m.entrance) css += '.en{animation:en .32s ease-out both}@keyframes en{from{opacity:0}}'
  if (flags.working) {
    css +=
      `.wd{animation:wd ${d.dur}s linear infinite}` +
      `@keyframes wd{from{stroke-dashoffset:${d.dash}}to{stroke-dashoffset:${d.dash - d.period}}}`
  }
  if (flags.breathe) css += '.ny{animation:ny 2.8s ease-in-out infinite}@keyframes ny{50%{opacity:.5}}'
  css += '@media (prefers-reduced-motion: reduce){*{animation:none!important}.wd{display:none}.wb{stroke-opacity:1}}'
  return css
}

function doc(H: number, css: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${H}"><style>${css}</style>${body}</svg>`
}

/** One agent's slot: a nested <svg> at a percentage x/width, which clips whatever it holds. */
function cell(i: number, n: number, H: number, inner: string, m: Motion): string {
  const body = m.entrance
    ? `<g class="en"${i > 0 ? ` style="animation-delay:${i * 40}ms"` : ''}>${inner}</g>`
    : inner
  return `<svg x="${fmt((i * 100) / n)}%" width="${fmt(100 / n)}%" height="${H}">${body}</svg>`
}

/**
 * A round-capped stroke that fills its cell minus `gap / 2` px at each end, at any cell width:
 * the line runs from 2c to 100% and is shifted left by c, where c = (h + gap) / 2.
 */
function rule(y: number, h: number, gap: number, attrs: string): string {
  const c = (h + gap) / 2
  return (
    `<line x1="${fmt(2 * c)}" x2="100%" y1="${fmt(y)}" y2="${fmt(y)}" transform="translate(-${fmt(c)})" ` +
    `stroke-width="${fmt(h)}" stroke-linecap="round" ${attrs}/>`
  )
}

/** The moving dash that makes a working segment look alive. */
function workDash(y: number, h: number, gap: number, d: Dash, k: number, attrs: string): string {
  const delay = k > 0 ? ` style="animation-delay:-${fmt((k * d.dur * 0.38) % d.dur)}s"` : ''
  return rule(y, h, gap, `${attrs} stroke-dasharray="${d.dash} ${d.period - d.dash}"${delay}`)
}

/** Narrow and wide cuts of a label; `render(text, tierClass)` draws one. */
function labels(
  name: string,
  n: number,
  reserve: number,
  charW: number,
  render: (text: string, tier: string) => string,
): { svg: string; tiered: boolean } {
  const narrow = fitName(name, Math.floor((NARROW_W / n - reserve) / charW))
  const wide = fitName(name, Math.floor((WIDE_W / n - reserve) / charW))
  if (narrow === wide) return { svg: narrow ? render(escapeXml(narrow), '') : '', tiered: false }
  return {
    svg: (narrow ? render(escapeXml(narrow), ' tn') : '') + (wide ? render(escapeXml(wide), ' tw') : ''),
    tiered: true,
  }
}

type TextStyle = { cls: string; weight: number; opacity?: number }

const LEDGER_TEXT: Record<PetState, TextStyle> = {
  'needs-you': { cls: 'fc', weight: 600 },
  working: { cls: 'fi', weight: 500 },
  done: { cls: 'fm', weight: 500 },
  idle: { cls: 'fm', weight: 500, opacity: 0.75 },
  error: { cls: 'fr', weight: 500 },
  finished: { cls: 'fi', weight: 500, opacity: 0.35 },
}

function textAttrs(t: TextStyle, tier: string): string {
  return (
    `font-size="10.5" font-weight="${t.weight}" class="${t.cls}${tier}"` +
    (t.opacity !== undefined ? ` fill-opacity="${t.opacity}"` : '')
  )
}

/** Full SVG document for the desktop app: Ledger — each agent's name over a 2px rule. */
export function bandSvg(
  sectors: readonly Sector[],
  opts?: { width?: number; reducedMotion?: boolean; entrance?: boolean },
): string {
  const H = BAND_H
  const h = 2
  const gap = 6
  const ruleY = 14
  const baseY = 9.5
  const padR = 5
  const m = motionOf(opts)
  const ordered = orderSectors(sectors)
  const n = ordered.length
  if (n === 0) {
    return doc(
      H,
      PALETTE_CSS,
      cell(0, 1, H, rule(ruleY, h, gap, 'class="si" stroke-opacity=".1"'), { on: false, entrance: false }),
    )
  }
  const d = dashFor(n)
  const states = ordered.map(s => safeState(s.state))
  let k = 0
  let tiered = false
  const body = ordered
    .map((sector, i) => {
      const st = states[i] ?? 'idle'
      let inner = ''
      switch (st) {
        case 'needs-you':
          inner = rule(ruleY, h, gap, `class="sc${m.on ? ' ny' : ''}"`)
          break
        case 'working':
          inner = rule(ruleY, h, gap, `class="si wb" stroke-opacity="${m.on ? '.2' : '1'}"`)
          if (m.on) inner += workDash(ruleY, h, gap, d, k++, 'class="si wd"')
          break
        case 'done':
          inner = rule(ruleY, h, gap, 'class="si" stroke-opacity=".5"')
          break
        case 'idle':
          inner = rule(ruleY, h, gap, 'class="si" stroke-opacity=".2"')
          break
        case 'error':
          inner = rule(ruleY, h, gap, 'class="sr"')
          break
        case 'finished':
          inner = rule(ruleY, h, gap, 'class="si" stroke-opacity=".08"')
          break
      }
      const t = LEDGER_TEXT[st]
      const label = labels(sector.name, n, gap / 2 + padR + 1, t.weight >= 600 ? 6.3 : 6, (text, tier) =>
        `<text x="${fmt(gap / 2 + padR)}" y="${baseY}" ${textAttrs(t, tier)}>${text}</text>`,
      )
      tiered ||= label.tiered
      // The inner <svg> is shifted left by padR, so its right edge (the clip) sits padR px inside the cell.
      if (label.svg) inner += `<svg x="-${padR}" width="100%" height="${H}">${label.svg}</svg>`
      return cell(i, n, H, inner, m)
    })
    .join('')
  const css =
    PALETTE_CSS +
    (tiered ? TIER_CSS : '') +
    motionCss(m, d, { working: states.includes('working'), breathe: states.includes('needs-you') })
  return doc(H, css, body)
}

function distributeCells(totalCells: number, count: number): number[] {
  const base = Math.floor(totalCells / count)
  const rem = totalCells % count
  const widths: number[] = []
  for (let i = 0; i < count; i++) {
    widths.push(base + (i < rem ? 1 : 0))
  }
  return widths
}

/** Terminal fallback: coloured runs that together are exactly `cols` columns wide. */
export function bandRuns(sectors: readonly Sector[], cols: number): Run[] {
  const total = Number.isFinite(cols) ? Math.max(0, Math.floor(cols)) : 0
  if (total === 0) return []

  if (sectors.length === 0) {
    return [{ text: '▱'.repeat(total), tone: 'track' }]
  }

  const ordered = orderSectors(sectors)
  const n = ordered.length

  // All sectors fit with at least 1 cell each and 1 space between adjacent sectors.
  if (2 * n - 1 <= total) {
    const avail = total - (n - 1)
    const widths = distributeCells(avail, n)
    const runs: Run[] = []
    ordered.forEach((sector, i) => {
      if (i > 0) runs.push({ text: ' ', tone: 'track' })
      const width = widths[i] ?? 1
      runs.push({ text: '▰'.repeat(width), tone: safeState(sector.state) })
    })
    return runs
  }

  // More sectors than fit: show as many sectors `k` as possible plus a trailing `+N` run.
  let bestK = 0
  for (let k = n - 1; k >= 1; k--) {
    const tagLen = `+${n - k}`.length
    if (2 * k + tagLen <= total) {
      bestK = k
      break
    }
  }

  if (bestK >= 1) {
    const tag = `+${n - bestK}`
    const remaining = total - bestK - tag.length
    const widths = distributeCells(remaining, bestK)
    const runs: Run[] = []
    for (let i = 0; i < bestK; i++) {
      const sector = ordered[i]
      if (!sector) continue
      if (i > 0) runs.push({ text: ' ', tone: 'track' })
      const width = widths[i] ?? 1
      runs.push({ text: '▰'.repeat(width), tone: safeState(sector.state) })
    }
    runs.push({ text: ' ', tone: 'track' })
    runs.push({ text: tag, tone: 'track' })
    return runs
  }

  // Not enough room for even 1 sector + space + `+N`; emit `+N` alone if it fits.
  const allTag = `+${n}`
  if (allTag.length <= total) {
    const runs: Run[] = []
    const pad = total - allTag.length
    if (pad > 0) runs.push({ text: '▱'.repeat(pad), tone: 'track' })
    runs.push({ text: allTag, tone: 'track' })
    return runs
  }

  // Extremely tiny `cols` where even `+N` exceeds `cols`.
  const first = ordered[0]
  return [{ text: '▰'.repeat(total), tone: first ? safeState(first.state) : 'track' }]
}
