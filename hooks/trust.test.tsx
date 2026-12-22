import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { parseBlockedChoices } from './register'

const PLUGIN = 'agents-hub'
const PANE_ID = 'agents-hub'

const PANE_PROPS = {
  title: 'Agents Hub',
  isFocused: false,
  bodyColumns: 40,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 20 },
  view: {},
} as const

const SURFACES = ['desktop', 'terminal'] as const

// Captured from real `hc read trust-claude` on a fresh temp folder (hh-build/trust-repro/trust-claude.screen.txt).
const TRUST_CLAUDE_SCREEN = [
  '────────────────────────────────────────────────────────────────────────────────',
  ' Accessing workspace:',
  '',
  ' /var/folders/xx/T/agents-hub-trust.TEST',
  '',
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source project, or work from your team). If not, take a moment to review what\'s in this',
  ' folder first.',
  '',
  ' Claude Code\'ll be able to read, edit, and execute files here.',
  '',
  ' Files here can run code and change settings without asking. Security guide',
  '',
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  '',
  ' enter to confirm · esc to cancel',
].join('\n')

// Captured from real `hc read trust-agy` on a fresh temp folder (hh-build/trust-repro/trust-agy.screen.txt).
const TRUST_AGY_SCREEN = [
  'Accessing workspace:',
  '',
  '/var/folders/xx/T/agents-hub-trust.TEST',
  '',
  'Do you trust the contents of this project?',
  '',
  'Antigravity CLI requires permission to read, edit, and execute files here.',
  '',
  '> Yes, I trust this folder',
  '  No, exit',
  '',
  '  ↑/↓ Navigate · enter Confirm',
  '                                                          Gemini 4 Neon · medium',
].join('\n')

function snapLine(seq: number, terminals: unknown[]): string {
  return JSON.stringify({ seq, terminals })
}

function makeTerminal(opts: {
  address: string
  name: string
  argv?: string[]
  app: string
  state: string
  kind?: string
  msg?: string
  createdMs?: number
}) {
  return {
    address: opts.address,
    name: opts.name,
    argv: opts.argv ?? ['claude'],
    cwd: '/tmp/agents-hub-trust',
    created_ms: opts.createdMs ?? 1000,
    finished_ms: null,
    exit_code: null,
    state: 'live',
    turn: 0,
    labels: {},
    parent: null,
    foreground: null,
    status: {
      app: opts.app,
      state: opts.state,
      ...(opts.kind ? { kind: opts.kind } : {}),
      ...(opts.msg ? { msg: opts.msg } : {}),
    },
    status_ms: 1500,
  }
}

function stubHost(
  on: On,
  clock: ReturnType<typeof mock.clock>,
  opts: {
    lines: readonly string[]
    tailStdout: string | (() => string)
    toolResultStdout: string
    onRun?: (argv: readonly string[]) => void
    onToast?: (text: string | undefined) => void
  },
) {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ID: 'sess-1' } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__agents-hub__${e.name}` } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    opts.onToast?.(e.text)
    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('ui.copy', () => ({ value: { isCopied: true } }))
  on('session.info', () => ({ value: { transcriptPath: '' } }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: opts.toolResultStdout } }))

  on('process.run', async (_, e) => {
    opts.onRun?.(e.argv)
    const joined = e.argv.join(' ')
    if (joined.includes('command -v hc')) {
      return {
        value: {
          exitCode: 0,
          stdout: '/x/hc\n/x/herdr-app\n',
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if (e.argv[1] === 'read') {
      return {
        value: {
          exitCode: 0,
          stdout: typeof opts.tailStdout === 'function' ? opts.tailStdout() : opts.tailStdout,
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  on('process.spawn', async function* () {
    yield { stream: 'stdout' as const, text: `${opts.lines.join('\n')}\n` }
    await clock.sleep(3_600_000)
    return { value: { code: 0, signal: null } }
  })
}

test('1. blocked Claude folder-trust prompt shows one button per choice on card without opening Live and sends choice', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const ranActions: string[][] = []
  const blocked = makeTerminal({
    address: 't3b',
    name: 'trust-claude',
    argv: ['claude'],
    app: 'claude-code',
    state: 'blocked',
    kind: 'permission',
    msg: 'trust this folder',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(100, [blocked])],
    tailStdout: TRUST_CLAUDE_SCREEN,
    toolResultStdout: JSON.stringify({ address: 't3b', name: 'trust-claude' }),
    onRun: argv => {
      if (argv[1] === 'keys' || argv[1] === 'send') ranActions.push([...argv])
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name trust-claude claude' })
  await clock.advance(2_500)
  await clock.settle()

  for (const surface of SURFACES) {
    ranActions.length = 0
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })

    // Do NOT open Live — choices must appear directly on the blocked card.
    const buttons = await ui.findAll({ type: 'Button' })
    const noBtn = buttons.find(b => typeof b.props.label === 'string' && /No, exit/i.test(b.props.label))
    const yesBtn = buttons.find(b => typeof b.props.label === 'string' && /Yes, I trust this folder/i.test(b.props.label))

    expect(noBtn).toBeDefined()
    expect(yesBtn).toBeDefined()
    expect(yesBtn?.key).toBeDefined()

    const press = ui.press({ key: yesBtn!.key! })
    await clock.advance(200)
    await press
    expect(
      ranActions.some(cmd => (cmd[1] === 'keys' || cmd[1] === 'send') && cmd.includes('t3b')),
    ).toBe(true)

    await ui.unmount()
  }
})

test('3. parseBlockedChoices parses Claude & Agy arrow menus and rejects agy idle input-box false positives', async () => {
  const claude = parseBlockedChoices(TRUST_CLAUDE_SCREEN)
  expect(claude).toEqual([
    { kind: 'arrow', index: 0, text: 'No, exit', isMarked: true },
    { kind: 'arrow', index: 1, text: 'Yes, I trust this folder', isMarked: false },
  ])

  const agy = parseBlockedChoices(TRUST_AGY_SCREEN)
  expect(agy).toEqual([
    { kind: 'arrow', index: 0, text: 'Yes, I trust this folder', isMarked: true },
    { kind: 'arrow', index: 1, text: 'No, exit', isMarked: false },
  ])

  expect(parseBlockedChoices('> \n')).toEqual([])
  expect(parseBlockedChoices('> some draft text\n')).toEqual([])
  expect(parseBlockedChoices('> some draft text\n  indented prose\n> another')).toEqual([])
})

test('4. arrow choice press computes keys from live marked row and refuses when prompt text changed', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const ranKeys: string[][] = []
  const toasts: (string | undefined)[] = []
  let currentScreen = TRUST_CLAUDE_SCREEN
  const blocked = makeTerminal({
    address: 't3d',
    name: 'trust-claude-2',
    argv: ['claude'],
    app: 'claude-code',
    state: 'blocked',
    kind: 'permission',
    msg: 'trust this folder',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(100, [blocked])],
    tailStdout: () => currentScreen,
    toolResultStdout: JSON.stringify({ address: 't3d', name: 'trust-claude-2' }),
    onRun: argv => {
      if (argv[1] === 'keys') ranKeys.push([...argv])
    },
    onToast: text => toasts.push(text),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name trust-claude-2 claude' })
  await clock.advance(2_500)
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })

  const buttons = await ui.findAll({ type: 'Button' })
  const yesBtn = buttons.find(b => typeof b.props.label === 'string' && /Yes, I trust this folder/i.test(b.props.label))
  expect(yesBtn?.key).toBeDefined()

  // Live screen has ❯ on index 0 (No, exit), so clicking index 1 (Yes) sends down + enter
  const press1 = ui.press({ key: yesBtn!.key! })
  await clock.advance(200)
  await press1
  expect(ranKeys).toContainEqual(['/x/hc', 'keys', 't3d', 'down', 'enter'])

  // If the prompt changed before press, refuse to send keys and toast instead
  ranKeys.length = 0
  currentScreen = ' ❯ Different option\n   Another option\n'
  const press2 = ui.press({ key: yesBtn!.key! })
  await clock.advance(200)
  await press2
  expect(ranKeys).toEqual([])
  expect(toasts).toContain('Prompt changed — open Live to answer')

  await ui.unmount()
})

test('2. blocked Antigravity folder-trust prompt shows one button per choice on card without opening Live and sends choice', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const ranActions: string[][] = []
  const blocked = makeTerminal({
    address: 't3c',
    name: 'trust-agy',
    argv: ['agy'],
    app: 'antigravity',
    state: 'blocked',
    kind: 'permission',
    msg: 'Trust this folder?',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(100, [blocked])],
    tailStdout: TRUST_AGY_SCREEN,
    toolResultStdout: JSON.stringify({ address: 't3c', name: 'trust-agy' }),
    onRun: argv => {
      if (argv[1] === 'keys' || argv[1] === 'send') ranActions.push([...argv])
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name trust-agy agy' })
  await clock.advance(2_500)
  await clock.settle()

  for (const surface of SURFACES) {
    ranActions.length = 0
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })

    // Do NOT open Live — choices must appear directly on the blocked card.
    const buttons = await ui.findAll({ type: 'Button' })
    const yesBtn = buttons.find(b => typeof b.props.label === 'string' && /Yes, I trust this folder/i.test(b.props.label))
    const noBtn = buttons.find(b => typeof b.props.label === 'string' && /No, exit/i.test(b.props.label))

    expect(yesBtn).toBeDefined()
    expect(noBtn).toBeDefined()
    // The help line under the menu is not a choice.
    expect(buttons.filter(b => /Navigate/.test(String(b.props.label)))).toEqual([])
    expect(yesBtn?.key).toBeDefined()

    const press = ui.press({ key: yesBtn!.key! })
    await clock.advance(200)
    await press
    expect(
      ranActions.some(cmd => (cmd[1] === 'keys' || cmd[1] === 'send') && cmd.includes('t3c')),
    ).toBe(true)

    await ui.unmount()
  }
})

test('3. parseBlockedChoices parses Claude & Agy arrow menus and rejects agy idle input-box false positives', async () => {
  const claude = parseBlockedChoices(TRUST_CLAUDE_SCREEN)
  expect(claude).toEqual([
    { kind: 'arrow', index: 0, text: 'No, exit', isMarked: true },
    { kind: 'arrow', index: 1, text: 'Yes, I trust this folder', isMarked: false },
  ])

  const agy = parseBlockedChoices(TRUST_AGY_SCREEN)
  expect(agy).toEqual([
    { kind: 'arrow', index: 0, text: 'Yes, I trust this folder', isMarked: true },
    { kind: 'arrow', index: 1, text: 'No, exit', isMarked: false },
  ])

  expect(parseBlockedChoices('> \n')).toEqual([])
  expect(parseBlockedChoices('> some draft text\n')).toEqual([])
  expect(parseBlockedChoices('> some draft text\n  indented prose\n> another')).toEqual([])
})

test('4. arrow choice press computes keys from live marked row and refuses when prompt text changed', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const ranKeys: string[][] = []
  const toasts: (string | undefined)[] = []
  let currentScreen = TRUST_CLAUDE_SCREEN
  const blocked = makeTerminal({
    address: 't3d',
    name: 'trust-claude-2',
    argv: ['claude'],
    app: 'claude-code',
    state: 'blocked',
    kind: 'permission',
    msg: 'trust this folder',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(100, [blocked])],
    tailStdout: () => currentScreen,
    toolResultStdout: JSON.stringify({ address: 't3d', name: 'trust-claude-2' }),
    onRun: argv => {
      if (argv[1] === 'keys') ranKeys.push([...argv])
    },
    onToast: text => toasts.push(text),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name trust-claude-2 claude' })
  await clock.advance(2_500)
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })

  const buttons = await ui.findAll({ type: 'Button' })
  const yesBtn = buttons.find(b => typeof b.props.label === 'string' && /Yes, I trust this folder/i.test(b.props.label))
  expect(yesBtn?.key).toBeDefined()

  // Live screen has ❯ on index 0 (No, exit), so clicking index 1 (Yes) sends down + enter
  const press1 = ui.press({ key: yesBtn!.key! })
  await clock.advance(200)
  await press1
  expect(ranKeys).toContainEqual(['/x/hc', 'keys', 't3d', 'down', 'enter'])

  // If the prompt changed before press, refuse to send keys and toast instead
  ranKeys.length = 0
  currentScreen = ' ❯ Different option\n   Another option\n'
  const press2 = ui.press({ key: yesBtn!.key! })
  await clock.advance(200)
  await press2
  expect(ranKeys).toEqual([])
  expect(toasts).toContain('Prompt changed — open Live to answer')

  await ui.unmount()
})
