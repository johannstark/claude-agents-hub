export type StreamTail = { text: string; updatedMs: number }

const DEFAULT_MAX_CHARS = 4000
const DEFAULT_TAIL_LINES = 16
const TURN_SEPARATOR = '───'

function safeTimestamp(now: number, prev: StreamTail | undefined): number {
  if (typeof now === 'number' && Number.isFinite(now)) return now
  if (prev && typeof prev.updatedMs === 'number' && Number.isFinite(prev.updatedMs)) return prev.updatedMs
  return 0
}

/** Appends streamed text, keeping at most the last `maxChars` characters (default 4000). */
export function appendText(
  tail: StreamTail | undefined,
  piece: string,
  now: number,
  maxChars = DEFAULT_MAX_CHARS,
): StreamTail {
  const updatedMs = safeTimestamp(now, tail)
  const limit =
    typeof maxChars === 'number' && Number.isFinite(maxChars) ? Math.max(0, Math.floor(maxChars)) : DEFAULT_MAX_CHARS
  if (limit === 0) return { text: '', updatedMs }

  const prevText = tail && typeof tail.text === 'string' ? tail.text : ''
  const add = typeof piece === 'string' ? piece : ''
  const combined = prevText + add
  const text = combined.length > limit ? combined.slice(-limit) : combined
  return { text, updatedMs }
}

/** Marks the start of a new response with a single separator line when prior output exists. */
export function newTurn(tail: StreamTail | undefined, now: number): StreamTail {
  const updatedMs = safeTimestamp(now, tail)
  const prevText = tail && typeof tail.text === 'string' ? tail.text : ''
  if (prevText.trim().length === 0) return { text: '', updatedMs }

  const trimmedEnd = prevText.replace(/\s+$/, '')
  const hasTrailingSep = trimmedEnd === TURN_SEPARATOR || trimmedEnd.endsWith(`\n${TURN_SEPARATOR}`)
  const next = hasTrailingSep ? `${trimmedEnd}\n` : `${trimmedEnd}\n${TURN_SEPARATOR}\n`
  const text = next.length > DEFAULT_MAX_CHARS ? next.slice(-DEFAULT_MAX_CHARS) : next
  return { text, updatedMs }
}

/** Returns the last `lines` non-empty lines (default 16), or '' if none. */
export function tailLines(tail: StreamTail | undefined, lines = DEFAULT_TAIL_LINES): string {
  if (!tail || typeof tail.text !== 'string' || tail.text.length === 0) return ''
  const limit =
    typeof lines === 'number' && Number.isFinite(lines) ? Math.floor(lines) : DEFAULT_TAIL_LINES
  if (limit <= 0) return ''

  const nonEmpty = tail.text.split(/\r?\n/).filter(line => line.trim().length > 0)
  if (nonEmpty.length === 0) return ''
  return nonEmpty.slice(-limit).join('\n')
}
