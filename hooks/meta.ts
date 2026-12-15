import type { AgentKind } from './types'

/** What the card shows; null when unknown. Values are display-ready. */
export type AgentMeta = { model: string | null; effort: string | null; mode: string | null }

export const EMPTY_META: AgentMeta = Object.freeze({
  model: null,
  effort: null,
  mode: null,
})

const EFFORT_LEVELS = new Set(['none', 'low', 'medium', 'high', 'xhigh', 'max'])

const AGY_VALUE_FLAGS = new Set([
  '--add-dir',
  '--agent',
  '--conversation',
  '-r',
  '--resume',
  '-i',
  '--prompt-interactive',
  '-p',
  '--prompt',
  '--input-format',
  '--output-format',
  '--json-schema',
  '--log-file',
  '--print-timeout',
  '--project',
  '--settings',
])

const CLAUDE_VALUE_FLAGS = new Set([
  '--add-dir',
  '--agent',
  '--agents',
  '--allowedTools',
  '--allowed-tools',
  '--append-system-prompt',
  '--append-system-prompt-file',
  '--autocompact',
  '--betas',
  '--debug-file',
  '--environment',
  '--fallback-model',
  '--input-format',
  '--json-schema',
  '--max-budget-usd',
  '--max-turns',
  '--mcp-config',
  '--output-format',
  '--plugin-dir',
  '-r',
  '--resume',
  '--session-id',
  '--settings',
  '--system-prompt',
  '--system-prompt-file',
])

const ANSI_RE =
  // eslint-disable-next-line no-control-regex
  /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g

const TRAILING_EFFORT_PAREN_RE = /\s*\((none|low|medium|high|xhigh|max)\)\s*$/i

const AGY_FOOTER_RE =
  /(?:^\s*|\?\s+for\s+shortcuts\s+|\s{2,})((?:accept edits|bypass permissions|[A-Za-z][A-Za-z0-9_-]*))\s*·\s*([^·\n]+?)\s*·\s*(none|low|medium|high|xhigh|max)\s*$/i

const AGY_BANNER_RE =
  /(?:^|[▄▀█▌▐▝▛▜▘▙▚▞▟░▒▓]\s+|\s{2,})((?:Gemini|Claude|Opus|Sonnet|Haiku)\s+[^\n()]+?)\s*\((none|low|medium|high|xhigh|max)\)\s*$/i

const AGY_ORCHESTRATOR_BANNER_RE =
  /(?:^|[▄▀█▌▐▝▛▜▘▙▚▞▟░▒▓]\s+|\s{2,})(Orchestrator\s*\([A-Za-z0-9-]+\))\s*$/i

const AGY_PROMPT_MODE_RE =
  /^\s*>\s*(auto|plan|accept[- ]edits|bypass(?:\s+permissions)?|default|turbo)\s+mode:/i

const CLAUDE_BANNER_WITH_EFFORT_RE =
  /(?:^|[▄▀█▌▐▝▛▜▘▙▚▞▟░▒▓]\s+|\s{2,})((?:Claude\s+)?(?:Opus|Sonnet|Haiku|Fable)(?:\s+\d+(?:\.\d+)?)?|claude-[a-z0-9.-]+)(?:\s*\([^)]*\))?\s+with\s+(none|low|medium|high|xhigh|max)\s+effort(?:\s*·|\s*$)/i

const CLAUDE_BANNER_MODEL_ONLY_RE =
  /(?:^|[▄▀█▌▐▝▛▜▘▙▚▞▟░▒▓]\s+|\s{2,})((?:Claude\s+)?(?:Opus|Sonnet|Haiku|Fable)(?:\s+\d+(?:\.\d+)?)?|claude-[a-z0-9.-]+)(?:\s*\([^)]*\))?\s*·\s*(?:Claude\s+\w+|API\b|Anthropic\b|Bedrock\b|Vertex\b|Foundry\b)/i

const CLAUDE_MODE_FOOTER_RE =
  /(?:^\s*(?:[⏵⏸▸►▶»]{1,2}\s*)?|[⏵⏸]{1,2}\s+)(auto\s+mode|plan\s+mode|accept\s+edits|bypass\s+permissions)\s+on(?=\s|$|\(|·)/i

const CLAUDE_EFFORT_CHIP_RE =
  /(?:^|\s|[●◐◑○◉•◆▪]\s*)(none|low|medium|high|xhigh|max)\s*·\s*\/effort\b/gi

function titleWord(word: string): string {
  if (!word) return ''
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

function normalizeEffort(raw: string, strict = true): string | null {
  const lower = raw.trim().toLowerCase()
  if (!lower) return null
  const canonical =
    lower === 'x-high' || lower === 'extra-high' || lower === 'extra high' ? 'xhigh' : lower
  if (EFFORT_LEVELS.has(canonical)) return canonical
  return strict ? null : canonical
}

function normalizeMode(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ')
  if (lower === 'auto' || lower === 'auto mode') return 'auto'
  if (lower === 'plan' || lower === 'plan mode') return 'plan'
  if (
    lower === 'accept edits' ||
    lower === 'accept-edits' ||
    lower === 'acceptedits' ||
    lower === 'accept_edits'
  ) {
    return 'accept edits'
  }
  if (
    lower === 'bypass' ||
    lower === 'bypass permissions' ||
    lower === 'bypass-permissions' ||
    lower === 'bypasspermissions' ||
    lower === 'bypass_permissions'
  ) {
    return 'bypass'
  }
  if (lower === 'default') return 'default'
  return lower
}

function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '')
}

function readFlagValue(
  argv: readonly string[],
  index: number,
  flag: string,
): { matched: boolean; value: string | null; nextIndex: number } {
  const arg = argv[index]
  if (typeof arg !== 'string') return { matched: false, value: null, nextIndex: index }

  if (arg === flag) {
    const next = argv[index + 1]
    if (typeof next === 'string' && next.length > 0 && !next.startsWith('-')) {
      return { matched: true, value: next, nextIndex: index + 1 }
    }
    return { matched: true, value: null, nextIndex: index }
  }

  const prefix = `${flag}=`
  if (arg.startsWith(prefix)) {
    const val = arg.slice(prefix.length)
    return { matched: true, value: val.length > 0 ? val : null, nextIndex: index }
  }

  return { matched: false, value: null, nextIndex: index }
}

/** Display form of a model id or name: gemini-4-neon-high -> "Gemini 4 Neon", gemini-4-hydrogen -> "Gemini 4 Hydrogen",
 *  claude-opus-5-5 / opus -> "Opus 5.5", sonnet -> "Sonnet", "Gemini 4 Neon" stays. Unknown: return as given. */
export function prettyModel(raw: string): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''

  // Strip trailing "(High)" / "(Medium)" effort label if present on an already-pretty name.
  const withoutEffortParen = trimmed.replace(TRAILING_EFFORT_PAREN_RE, '').trim()
  const candidate = withoutEffortParen.length > 0 ? withoutEffortParen : trimmed
  const lower = candidate.toLowerCase()

  // Short Claude aliases
  if (lower === 'opus') return 'Opus 5.5'
  if (lower === 'sonnet') return 'Sonnet'
  if (lower === 'haiku') return 'Haiku'
  if (lower === 'fable') return 'Fable'

  // Optional `models/` prefix on model IDs
  const idLower = lower.startsWith('models/') ? lower.slice('models/'.length) : lower

  // Gemini orchestrator IDs
  const orchMatch = /^gemini-pro-orchestrator(?:-([a-z0-9]+))?$/.exec(idLower)
  if (orchMatch) {
    const tier = orchMatch[1]
    return tier ? `Orchestrator (${titleWord(tier)})` : 'Orchestrator (Carbon)'
  }

  // Gemini IDs: e.g. gemini-4-neon-high, gemini-4-hydrogen, gemini-2.5-pro, gemini-2-5-flash-lite
  if (idLower.startsWith('gemini-') && !/\s/.test(idLower)) {
    const stripped = idLower.replace(/-(?:none|low|medium|high|xhigh|max)$/, '')
    const geminiMatch = /^gemini-(\d+)(?:[.-](\d{1,2}))?-([a-z][a-z0-9-]*)$/.exec(stripped)
    if (geminiMatch) {
      const major = geminiMatch[1]
      const minor = geminiMatch[2]
      const rest = geminiMatch[3]
      if (major && rest) {
        const version = minor ? `${major}.${minor}` : major
        const name = rest
          .split('-')
          .filter((part) => part.length > 0)
          .map(titleWord)
          .join(' ')
        return `Gemini ${version} ${name}`
      }
    }
  }

  // Claude IDs: claude-opus-5-5, claude-opus-5-5-high, claude-sonnet-4-6-20260101, claude-opus-4-20250514
  const claudeModern =
    /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:[.-](\d{1,2}))?(?:-(?:20\d{6}|none|low|medium|high|xhigh|max))*$/.exec(
      idLower,
    )
  if (claudeModern) {
    const family = claudeModern[1]
    const major = claudeModern[2]
    const minor = claudeModern[3]
    if (family && major) {
      const version = minor ? `${major}.${minor}` : major
      return `${titleWord(family)} ${version}`
    }
  }

  // Older Claude 3.x IDs: claude-3-5-sonnet-20241022
  const claudeLegacy = /^claude-(\d+)(?:[.-](\d{1,2}))?-(opus|sonnet|haiku)(?:-20\d{6})?$/.exec(
    idLower,
  )
  if (claudeLegacy) {
    const major = claudeLegacy[1]
    const minor = claudeLegacy[2]
    const family = claudeLegacy[3]
    if (family && major) {
      const version = minor ? `${major}.${minor}` : major
      return `${titleWord(family)} ${version}`
    }
  }

  // Short family+version IDs: opus-5-5, sonnet-4-5
  const shortClaude =
    /^(opus|sonnet|haiku|fable)-(\d+)(?:[.-](\d{1,2}))?(?:-(?:none|low|medium|high|xhigh|max))?$/.exec(
      idLower,
    )
  if (shortClaude) {
    const family = shortClaude[1]
    const major = shortClaude[2]
    const minor = shortClaude[3]
    if (family && major) {
      const version = minor ? `${major}.${minor}` : major
      return `${titleWord(family)} ${version}`
    }
  }

  return candidate
}

/** From the launch argv. agy: --model <id>, --effort <level>, --mode <accept-edits|auto|plan>,
 *  --dangerously-skip-permissions => mode "bypass". claude: --model <id|alias>, --effort <level>,
 *  --permission-mode <mode>, --dangerously-skip-permissions => "bypass". Accept `--flag value` and `--flag=value`. */
export function metaFromArgv(argv: readonly string[], kind: AgentKind): Partial<AgentMeta> {
  if (!Array.isArray(argv) || argv.length === 0) return {}
  if (kind !== 'gemini' && kind !== 'claude') return {}

  const out: Partial<AgentMeta> = {}
  const modeFlag = kind === 'gemini' ? '--mode' : '--permission-mode'
  const skipFlags = kind === 'gemini' ? AGY_VALUE_FLAGS : CLAUDE_VALUE_FLAGS
  let hasBypass = false

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (typeof arg !== 'string') continue
    if (arg === '--') break

    if (arg === '--dangerously-skip-permissions' || arg === '--dangerously-skip-permissions=true') {
      hasBypass = true
      continue
    }

    const modelRes = readFlagValue(argv, i, '--model')
    if (modelRes.matched) {
      i = modelRes.nextIndex
      if (modelRes.value) {
        const pretty = prettyModel(modelRes.value)
        if (pretty) out.model = pretty
      }
      continue
    }

    const effortRes = readFlagValue(argv, i, '--effort')
    if (effortRes.matched) {
      i = effortRes.nextIndex
      if (effortRes.value) {
        const effort = normalizeEffort(effortRes.value, false)
        if (effort) out.effort = effort
      }
      continue
    }

    const modeRes = readFlagValue(argv, i, modeFlag)
    if (modeRes.matched) {
      i = modeRes.nextIndex
      if (modeRes.value) {
        const mode = normalizeMode(modeRes.value)
        if (mode) out.mode = mode
      }
      continue
    }

    // Skip value of other known value-taking flags so prompts like `-i --mode` are not misread.
    if (skipFlags.has(arg) && i + 1 < argv.length) {
      i += 1
    }
  }

  if (hasBypass) {
    out.mode = 'bypass'
  }

  return out
}

/** From screen text. Use the LAST match in the text (the newest footer wins).
 *  agy: footer like `auto · Gemini 4 Neon · medium` (mode · model · effort); banner `Gemini 4 Neon (Medium)`;
 *       a line `> Auto mode: ...` also means mode auto.
 *  claude: banner `Opus 5.5 with high effort · Claude Pro` (model + effort); footer `⏵⏵ auto mode on` /
 *       `plan mode on` / `accept edits on` / `bypass permissions on` (mode); effort chip like `● high · /effort`.
 *  No match => {}. Never throw. */
export function metaFromScreen(screen: string, kind: AgentKind): Partial<AgentMeta> {
  if (typeof screen !== 'string' || screen.length === 0) return {}
  if (kind !== 'gemini' && kind !== 'claude') return {}

  const clean = stripAnsi(screen).replace(/\r\n?/g, '\n')
  const lines = clean.split('\n')
  const out: Partial<AgentMeta> = {}

  if (kind === 'gemini') {
    for (const line of lines) {
      const banner = AGY_BANNER_RE.exec(line)
      if (banner && banner[1] && banner[2]) {
        const model = prettyModel(banner[1])
        const effort = normalizeEffort(banner[2], true)
        if (model) out.model = model
        if (effort) out.effort = effort
      } else {
        const orch = AGY_ORCHESTRATOR_BANNER_RE.exec(line)
        if (orch && orch[1]) {
          const model = prettyModel(orch[1])
          if (model) out.model = model
        }
      }

      const promptMode = AGY_PROMPT_MODE_RE.exec(line)
      if (promptMode && promptMode[1]) {
        const mode = normalizeMode(promptMode[1])
        if (mode) out.mode = mode
      }

      const footer = AGY_FOOTER_RE.exec(line)
      if (footer && footer[1] && footer[2] && footer[3]) {
        const mode = normalizeMode(footer[1])
        const model = prettyModel(footer[2])
        const effort = normalizeEffort(footer[3], true)
        if (mode) out.mode = mode
        if (model) out.model = model
        if (effort) out.effort = effort
      }
    }
    return out
  }

  // kind === 'claude'
  for (const line of lines) {
    const bannerWithEffort = CLAUDE_BANNER_WITH_EFFORT_RE.exec(line)
    if (bannerWithEffort && bannerWithEffort[1] && bannerWithEffort[2]) {
      const model = prettyModel(bannerWithEffort[1])
      const effort = normalizeEffort(bannerWithEffort[2], true)
      if (model) out.model = model
      if (effort) out.effort = effort
    } else {
      const bannerModelOnly = CLAUDE_BANNER_MODEL_ONLY_RE.exec(line)
      if (bannerModelOnly && bannerModelOnly[1]) {
        const model = prettyModel(bannerModelOnly[1])
        if (model) out.model = model
      }
    }

    const modeFooter = CLAUDE_MODE_FOOTER_RE.exec(line)
    if (modeFooter && modeFooter[1]) {
      const mode = normalizeMode(modeFooter[1])
      if (mode) out.mode = mode
    }

    CLAUDE_EFFORT_CHIP_RE.lastIndex = 0
    let chipMatch: RegExpExecArray | null
    while ((chipMatch = CLAUDE_EFFORT_CHIP_RE.exec(line)) !== null) {
      if (chipMatch[1]) {
        const effort = normalizeEffort(chipMatch[1], true)
        if (effort) out.effort = effort
      }
    }
  }

  return out
}

/** Later parts win field by field, but a null/undefined never erases a known value. */
export function mergeMeta(...parts: Partial<AgentMeta>[]): AgentMeta {
  let model: string | null = null
  let effort: string | null = null
  let mode: string | null = null

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    if (typeof part.model === 'string' && part.model.trim().length > 0) {
      model = part.model.trim()
    }
    if (typeof part.effort === 'string' && part.effort.trim().length > 0) {
      effort = part.effort.trim()
    }
    if (typeof part.mode === 'string' && part.mode.trim().length > 0) {
      mode = part.mode.trim()
    }
  }

  return { model, effort, mode }
}

/** "Gemini 4 Neon · high · auto": known parts only, in that order; "" when all unknown. */
export function metaLine(m: AgentMeta): string {
  if (!m || typeof m !== 'object') return ''
  const parts: string[] = []
  if (typeof m.model === 'string' && m.model.trim().length > 0) parts.push(m.model.trim())
  if (typeof m.effort === 'string' && m.effort.trim().length > 0) parts.push(m.effort.trim())
  if (typeof m.mode === 'string' && m.mode.trim().length > 0) parts.push(m.mode.trim())
  return parts.join(' · ')
}
