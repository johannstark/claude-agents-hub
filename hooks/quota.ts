export type QuotaWindow = { kind: '5h' | 'weekly'; usedPct: number | null; resetsAtMs: number | null }

export type QuotaSource = {
  provider: 'claude' | 'antigravity'
  windows: QuotaWindow[]
  extra: { label: string; windows: QuotaWindow[] }[]
  readAtMs: number | null
  error: string | null
}

function emptyWindows(): QuotaWindow[] {
  return [
    { kind: '5h', usedPct: null, resetsAtMs: null },
    { kind: 'weekly', usedPct: null, resetsAtMs: null },
  ]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clamp(n: number, min: number, max: number): number {
  if (n < min) return min
  if (n > max) return max
  return n === 0 ? 0 : n
}

function parseTimeMs(raw: unknown): number | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  const ms = Date.parse(trimmed)
  return Number.isFinite(ms) ? ms : null
}

function normalizeWindowKind(raw: unknown, id?: unknown): '5h' | 'weekly' | null {
  if (typeof raw === 'string') {
    const k = raw.trim().toLowerCase()
    if (k === '5h' || k === 'five_hour') return '5h'
    if (k === 'weekly' || k === 'seven_day') return 'weekly'
  }
  if (typeof id === 'string') {
    const s = id.trim().toLowerCase()
    if (s === '5h' || s.endsWith('-5h') || s.endsWith('_5h')) return '5h'
    if (s === 'weekly' || s.endsWith('-weekly') || s.endsWith('_weekly')) return 'weekly'
  }
  return null
}

function hasAnyReading(windows: readonly QuotaWindow[]): boolean {
  return windows.some((w) => w.usedPct !== null && Number.isFinite(w.usedPct))
}

function hasAnyUsage(windows: readonly QuotaWindow[]): boolean {
  return windows.some((w) => w.usedPct !== null && Number.isFinite(w.usedPct) && w.usedPct > 0)
}

function cleanError(raw: string): string {
  const clean = raw.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (clean.length <= 120) return clean
  return `${clean.slice(0, 119).trimEnd()}…`
}

function readAgyError(obj: Record<string, unknown>): string {
  const candidates: unknown[] = [
    isRecord(obj.error) ? obj.error.message : obj.error,
    obj.message,
    isRecord(obj.command) ? obj.command.error : undefined,
  ]
  for (const c of candidates) {
    if (typeof c === 'string') {
      const cleaned = cleanError(c)
      if (cleaned.length > 0) return cleaned
    }
  }
  if (typeof obj.status === 'string') {
    const s = cleanError(obj.status)
    if (s.length > 0) return `agy status: ${s}`
  }
  return 'unexpected agy response'
}

function parseAgyBuckets(buckets: unknown): QuotaWindow[] {
  const result = emptyWindows()
  if (!Array.isArray(buckets)) return result
  for (const raw of buckets) {
    if (!isRecord(raw)) continue
    const kind = normalizeWindowKind(raw.window, raw.id)
    if (kind === null) continue
    const idx = kind === '5h' ? 0 : 1
    let usedPct: number | null = null
    if (typeof raw.remaining_fraction === 'number' && Number.isFinite(raw.remaining_fraction)) {
      const frac = clamp(raw.remaining_fraction, 0, 1)
      const rawUsed = Math.round((1 - frac) * 1000) / 10
      usedPct = clamp(rawUsed, 0, 100)
    }
    const resetsAtMs = parseTimeMs(raw.reset_time)
    result[idx] = { kind, usedPct, resetsAtMs }
  }
  return result
}

function isGeminiGroup(name: string, buckets: unknown): boolean {
  if (/\bgemini\b/i.test(name)) return true
  if (Array.isArray(buckets)) {
    for (const b of buckets) {
      if (isRecord(b) && typeof b.id === 'string' && /^gemini\b/i.test(b.id.trim())) {
        return true
      }
    }
  }
  return false
}

function isThirdPartyGroup(name: string, buckets: unknown): boolean {
  if (/\b(claude|gpt)\b/i.test(name)) return true
  if (Array.isArray(buckets)) {
    for (const b of buckets) {
      if (isRecord(b) && typeof b.id === 'string' && /^3p\b/i.test(b.id.trim())) {
        return true
      }
    }
  }
  return false
}

export function claudeQuota(
  limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[],
  now: number,
): QuotaSource {
  const windows = emptyWindows()
  if (Array.isArray(limits)) {
    for (const item of limits) {
      if (!isRecord(item)) continue
      const kind = normalizeWindowKind(item.kind)
      if (kind === null) continue
      const idx = kind === '5h' ? 0 : 1
      const usedPct =
        typeof item.percentUsed === 'number' && Number.isFinite(item.percentUsed)
          ? clamp(item.percentUsed, 0, 100)
          : null
      const resetsAtMs = parseTimeMs(item.resetsAt)
      windows[idx] = { kind, usedPct, resetsAtMs }
    }
  }
  const readAtMs = hasAnyReading(windows) && Number.isFinite(now) ? now : null
  return {
    provider: 'claude',
    windows,
    extra: [],
    readAtMs,
    error: null,
  }
}

export function agyQuota(stdout: string, now: number): QuotaSource {
  const fail = (error: string): QuotaSource => ({
    provider: 'antigravity',
    windows: emptyWindows(),
    extra: [],
    readAtMs: null,
    error,
  })

  if (typeof stdout !== 'string' || stdout.trim().length === 0) {
    return fail('empty agy output')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(stdout.trim())
  } catch {
    return fail('invalid agy JSON')
  }

  if (!isRecord(parsed)) {
    return fail('invalid agy JSON')
  }

  if (parsed.status !== 'SUCCESS') {
    return fail(readAgyError(parsed))
  }

  const command = isRecord(parsed.command) ? parsed.command : null
  const data = command && isRecord(command.data) ? command.data : null
  const groups = data && Array.isArray(data.groups) ? data.groups : null
  if (!groups) {
    return fail('missing quota groups')
  }

  let geminiWindows: QuotaWindow[] | null = null
  const extraCandidates: { label: string; windows: QuotaWindow[]; thirdParty: boolean }[] = []

  for (const rawGroup of groups) {
    if (!isRecord(rawGroup)) continue
    const rawName = typeof rawGroup.name === 'string' ? rawGroup.name.trim() : ''
    const windows = parseAgyBuckets(rawGroup.buckets)
    if (geminiWindows === null && isGeminiGroup(rawName, rawGroup.buckets)) {
      geminiWindows = windows
    } else {
      extraCandidates.push({
        label: rawName.length > 0 ? rawName : 'Other',
        windows,
        thirdParty: isThirdPartyGroup(rawName, rawGroup.buckets),
      })
    }
  }

  // Fallback when a single generic group is provided without Gemini or 3p labels.
  if (geminiWindows === null && extraCandidates.length === 1) {
    const sole = extraCandidates[0]
    if (sole && !sole.thirdParty) {
      geminiWindows = sole.windows
      extraCandidates.length = 0
    }
  }

  const windows = geminiWindows ?? emptyWindows()
  const extra = extraCandidates
    .filter((g) => hasAnyUsage(g.windows))
    .map((g) => ({ label: g.label, windows: g.windows }))

  const anyReading = hasAnyReading(windows) || extra.some((g) => hasAnyReading(g.windows))
  const readAtMs = anyReading && Number.isFinite(now) ? now : null

  return {
    provider: 'antigravity',
    windows,
    extra,
    readAtMs,
    error: null,
  }
}

export function remainingPct(w: QuotaWindow): number | null {
  if (w.usedPct === null || !Number.isFinite(w.usedPct)) return null
  const rem = Math.round(100 - w.usedPct)
  return clamp(rem, 0, 100)
}

export function severity(w: QuotaWindow): 'ok' | 'low' | 'out' | 'unknown' {
  const rem = remainingPct(w)
  if (rem === null) return 'unknown'
  if (rem <= 0) return 'out'
  if (rem <= 20) return 'low'
  return 'ok'
}

export function tightest(windows: readonly QuotaWindow[]): QuotaWindow | null {
  let best: QuotaWindow | null = null
  let bestRem = Infinity
  for (const w of windows) {
    if (w.usedPct === null || !Number.isFinite(w.usedPct)) continue
    const rem = clamp(100 - w.usedPct, 0, 100)
    if (rem < bestRem) {
      bestRem = rem
      best = w
    }
  }
  return best
}

export function resetIn(w: QuotaWindow, now: number): string {
  if (w.resetsAtMs === null || !Number.isFinite(w.resetsAtMs) || !Number.isFinite(now)) return ''
  const diffMs = w.resetsAtMs - now
  if (diffMs <= 0) return ''
  const totalMin = Math.floor(diffMs / 60_000)
  if (totalMin < 1) return 'resets in <1m'
  if (totalMin < 60) return `resets in ${totalMin}m`
  const totalHours = Math.floor(totalMin / 60)
  if (totalHours < 24) {
    const remMin = totalMin % 60
    return remMin > 0 ? `resets in ${totalHours}h ${remMin}m` : `resets in ${totalHours}h`
  }
  const days = Math.floor(totalHours / 24)
  const remHours = totalHours % 24
  return remHours > 0 ? `resets in ${days}d ${remHours}h` : `resets in ${days}d`
}

export function ageText(readAtMs: number | null, now: number): string {
  if (readAtMs === null || !Number.isFinite(readAtMs) || !Number.isFinite(now)) {
    return 'no reading yet'
  }
  const diffMs = Math.max(0, now - readAtMs)
  const totalMin = Math.floor(diffMs / 60_000)
  if (totalMin < 1) return 'just now'
  if (totalMin < 60) return `${totalMin}m ago`
  const totalHours = Math.floor(totalMin / 60)
  if (totalHours < 24) return `${totalHours}h ago`
  const days = Math.floor(totalHours / 24)
  return `${days}d ago`
}

export function rowSummary(src: QuotaSource): string {
  const w5 = src.windows.find((w) => w.kind === '5h')
  const wWk = src.windows.find((w) => w.kind === 'weekly')
  const r5 = w5 ? remainingPct(w5) : null
  const rWk = wWk ? remainingPct(wWk) : null
  const p5 = r5 !== null ? `5h ${r5}% left` : '5h —'
  const pWk = rWk !== null ? `wk ${rWk}% left` : 'wk —'
  return `${p5} · ${pWk}`
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function localHHMM(ms: number): string {
  const d = new Date(ms)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function futureResetMs(w: QuotaWindow, now: number): number | null {
  if (w.resetsAtMs !== null && Number.isFinite(w.resetsAtMs) && Number.isFinite(now) && w.resetsAtMs > now) {
    return w.resetsAtMs
  }
  return null
}

function bindingOutWindow(src: QuotaSource | null, now: number): QuotaWindow | null {
  if (!src) return null
  let best: QuotaWindow | null = null
  for (const candidate of src.windows) {
    if (severity(candidate) !== 'out') continue
    if (best === null) {
      best = candidate
      continue
    }
    const bestReset = futureResetMs(best, now)
    const candReset = futureResetMs(candidate, now)
    if (candReset !== null && bestReset === null) {
      best = candidate
    } else if (candReset !== null && bestReset !== null && candReset > bestReset) {
      best = candidate
    } else if (candReset === null && bestReset === null && candidate.kind === 'weekly') {
      best = candidate
    }
  }
  return best
}

function hasRoom(src: QuotaSource | null): boolean {
  if (!src || src.error !== null) return false
  const t = tightest(src.windows)
  return t !== null && severity(t) !== 'out'
}

function formatOutClause(label: string, w: QuotaWindow, now: number): string {
  const reset = futureResetMs(w, now)
  if (reset !== null) {
    return `${label} is out until ${localHHMM(reset)} (${w.kind}).`
  }
  return `${label} is out (${w.kind}).`
}

export function limitSentence(
  claude: QuotaSource | null,
  agy: QuotaSource | null,
  now: number,
): string | null {
  const claudeOut = bindingOutWindow(claude, now)
  const agyOut = bindingOutWindow(agy, now)
  if (!claudeOut && !agyOut) return null
  if (claudeOut && agyOut) {
    return `${formatOutClause('Claude', claudeOut, now)} ${formatOutClause('Antigravity', agyOut, now)}`
  }
  if (claudeOut) {
    const clause = formatOutClause('Claude', claudeOut, now)
    return hasRoom(agy) ? `${clause} Antigravity has room.` : clause
  }
  if (agyOut) {
    const clause = formatOutClause('Antigravity', agyOut, now)
    return hasRoom(claude) ? `${clause} Claude has room.` : clause
  }
  return null
}

/** The app's own wording: 'Resets at 6:40 PM' today, 'Resets Fri 4:00 PM' later, '' when unknown or past. */
export function resetLabel(w: QuotaWindow, now: number): string {
  if (w.resetsAtMs === null || !Number.isFinite(w.resetsAtMs) || w.resetsAtMs <= now) return ''
  const d = new Date(w.resetsAtMs)
  const n = new Date(now)
  const h = d.getHours()
  const time = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  if (sameDay) return `Resets at ${time}`
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] ?? ''
  const inAWeek = w.resetsAtMs - now < 6.5 * 86_400_000
  return inAWeek ? `Resets ${day} ${time}` : `Resets ${d.getMonth() + 1}/${d.getDate()} ${time}`
}
