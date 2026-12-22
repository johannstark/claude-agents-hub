import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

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

const ABOVE_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 8,
  bodyColumns: 80,
  scroll: { offset: 0, bodyRows: 8 },
  view: {},
} as const

const SURFACES = ['desktop', 'terminal'] as const

const SAMPLE_LINES = [
  '{"channel":null,"seq":82,"terminals":[{"address":"t5","argv":["/bin/zsh","-l"],"cols":200,"created_ms":1794788544530,"cwd":"/Users/dev/code/demo-app","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["/bin/zsh","-l"],"cwd":"/Users/dev/code/demo-app","name":"zsh","pid":61841},"identity":"ghostty 1.3.2-dev","keep":true,"labels":{"herdr.seen":"48","herdr.space":"spf373650d9983e8715bf27304b050c8ac","herdr.tab":"tb9ced268aa2a75613af35205585da41ab","where":"demo-app / W1"},"name":null,"notify":true,"parent":null,"pid":61841,"reason":null,"reported":false,"rm":false,"rows":120,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":1796358013998,"template":null,"title":"dev@my-mac:~/code/demo-app","turn":48},{"address":"t13","argv":["/bin/zsh","-l"],"cols":200,"created_ms":1796236502210,"cwd":"/Users/dev/code/demo-app","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["/bin/zsh","-l"],"cwd":"/Users/dev/code/demo-app","name":"zsh","pid":61842},"identity":"ghostty 1.3.2-dev","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spf373650d9983e8715bf27304b050c8ac","herdr.tab":"tb9ced268aa2a75613af35205585da41ab","where":"demo-app / W1"},"name":null,"notify":true,"parent":null,"pid":61842,"reason":null,"reported":false,"rm":false,"rows":120,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":1796357927903,"template":null,"title":"dev@my-mac:~/code/demo-app","turn":0}]}',
  '{"jsonrpc":"2.0","method":"event","params":{"data":{"address":"t1d","argv":["sh","-c","echo hi; sleep 1"],"cols":200,"created_ms":1797345924236,"cwd":"/tmp/work","die_with_parent":false,"exit_code":null,"finished_ms":null,"identity":"ghostty 1.3.2-dev","keep":false,"labels":{},"name":"ev-probe","notify":false,"parent":null,"pid":57134,"reason":null,"reported":false,"rm":true,"rows":120,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"","turn":0},"seq":83,"terminal":"t1d","type":"created"}}',
  '{"jsonrpc":"2.0","method":"event","params":{"data":{"argv":["sh","-c","echo hi; sleep 1"],"cwd":"/tmp/work","name":"bash","pid":57134},"seq":84,"terminal":"t1d","type":"foreground"}}',
  '{"jsonrpc":"2.0","method":"event","params":{"data":{"exit_code":0,"finished_ms":1797345925278,"reason":"exited","signal":null},"seq":85,"terminal":"t1d","type":"finished"}}',
  '{"jsonrpc":"2.0","method":"event","params":{"data":{},"seq":86,"terminal":"t1d","type":"removed"}}',
  '{"jsonrpc":"2.0","method":"event","params":{"data":{"records":{},"reported":true,"status":{"app":"antigravity","state":"idle"},"status_ms":1797346064448},"seq":95,"terminal":"t1f","type":"status"}}',
] as const

// What `hc run --bg` really prints (verified live): one flat JSON object.
const CREATED_T1D = JSON.stringify({
  address: 't1d', agent: 'sh', cwd: '/tmp', name: 'ev-probe', state: 'live', turn: 0,
})

function snapLine(seq: number, terminals: unknown[]): string {
  return JSON.stringify({ seq, terminals })
}

function eventLine(seq: number, terminal: string, type: string, data: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { seq, terminal, type, data } })
}

function makeTerminal(opts: {
  address: string
  name: string
  argv?: string[]
  program?: string
  app?: string
  state?: string
  kind?: string
  msg?: string
  createdMs?: number
}) {
  return {
    address: opts.address,
    name: opts.name,
    argv: opts.argv ?? ['claude'],
    cwd: '/tmp/work',
    created_ms: opts.createdMs ?? 1000,
    finished_ms: null,
    exit_code: null,
    state: 'live',
    turn: 1,
    labels: {},
    parent: null,
    foreground: opts.program ? { name: opts.program, argv: opts.argv ?? [opts.program], cwd: '/tmp/work', pid: 100 } : null,
    status: opts.state
      ? {
          app: opts.app ?? 'claude',
          state: opts.state,
          ...(opts.kind ? { kind: opts.kind } : {}),
          ...(opts.msg ? { msg: opts.msg } : {}),
        }
      : null,
    status_ms: 1500,
  }
}

function stubHost(
  on: On,
  clock: ReturnType<typeof mock.clock>,
  opts: {
    lines: readonly string[]
    tailStdout?: string
    tailByAddr?: Record<string, string>
    metaByAddr?: Record<string, string | (() => string)>
    metaDelayMs?: number
    toolResultStdout?: string | ((command: string) => string)
    onRun?: (argv: readonly string[]) => void
    onCommandRegister?: (spec: Record<string, unknown>) => void
    onToolRegister?: (spec: Record<string, unknown>) => void
    onUiOpen?: (pane: { id: string; title?: string }) => void
    onCopy?: (e: { text: string; surface?: string }) => void
    agyUsageStdout?: string | (() => string)
    agyUsageExitCode?: number
    sessionUsageRateLimits?: { kind: string; percentUsed: number; resetsAt?: string }[]
  },
) {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ID: 'sess-1' } }))
  on('command.register', (_, e) => {
    opts.onCommandRegister?.(e as unknown as Record<string, unknown>)
    return { value: { command: e.name } }
  })
  on('tool.register', (_, e) => {
    opts.onToolRegister?.(e as unknown as Record<string, unknown>)
    return { value: { tool: `mcp__agents-hub__${e.name}` } }
  })
  on('ui.open', (_, e) => {
    opts.onUiOpen?.({ id: e.id, title: e.title })
    return { value: { isPlaced: true } }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('ui.copy', (_, e) => {
    opts.onCopy?.({ text: e.text, surface: e.surface })
    return { value: { isCopied: true } }
  })
  on('session.info', () => ({ value: { transcriptPath: '' } }))
  if (opts.sessionUsageRateLimits !== undefined) {
    on('session.usage', () => ({
      value: {
        startedAt: 0,
        context: { window: 200_000 },
        rateLimits: opts.sessionUsageRateLimits ?? [],
      },
    }) as never)
  }
  on('tool.call', { tool: 'Bash' }, (_, e) => {
    const out =
      typeof opts.toolResultStdout === 'function' ? opts.toolResultStdout(e.command) : opts.toolResultStdout
    return { result: out ? { stdout: out } : {} }
  })

  on('process.run', async (_, e) => {
    opts.onRun?.(e.argv)
    const joined = e.argv.join(' ')
    if (joined.includes('command -v hc')) {
      const bins = ['/x/hc', '/x/herdr-app', ...(opts.agyUsageStdout !== undefined ? ['/x/agy'] : [])]
      return {
        value: {
          exitCode: 0,
          stdout: `${bins.join('\n')}\n`,
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if (e.argv[0] === '/x/agy' && e.argv[1] === 'usage') {
      const stdout = typeof opts.agyUsageStdout === 'function' ? opts.agyUsageStdout() : (opts.agyUsageStdout ?? '')
      return {
        value: {
          exitCode: opts.agyUsageExitCode ?? 0,
          stdout,
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    }
    if (e.argv[1] === 'read') {
      const addr = e.argv[2] ?? ''
      const linesIdx = e.argv.indexOf('--lines')
      const isMetaRead = linesIdx >= 0 && e.argv[linesIdx + 1] === '400'
      if (isMetaRead && opts.metaDelayMs) {
        await clock.sleep(opts.metaDelayMs)
      }
      const metaEntry = opts.metaByAddr?.[addr]
      const metaOut = typeof metaEntry === 'function' ? metaEntry() : metaEntry
      const stdout =
        (isMetaRead ? metaOut : opts.tailByAddr?.[addr]) ?? opts.tailStdout ?? 'tail line 1\ntail line 2\n'
      return {
        value: {
          exitCode: 0,
          stdout,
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

test('1. pane with no agents shows empty text and the scope toggle on desktop and terminal', async ($, on) => {
  mock.clock(on, { now: 10_000 })
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })

    const empty = await ui.find({
      type: 'Text',
      text: /Herdr agents and Claude subagents show up here\./,
    })
    expect(empty?.text).toBe('Herdr agents and Claude subagents show up here.')
    expect((await ui.find({ type: 'Text', text: /No agents/ }))?.text).toBe('No agents')
    expect((await ui.find({ key: 'scope-session', type: 'Button' }))?.props.label).toBe('This session 0')
    expect((await ui.find({ key: 'scope-all', type: 'Button' }))?.props.label).toBe('All 0')
    const wakeBtn = await ui.find({ key: 'autowake', type: 'Button' })
    expect(wakeBtn?.props.label).toBe('On')
    expect(wakeBtn?.props.variant).toBe('primary')
    await ui.unmount()
  }
})

test('2. hc events stream (sample-events.jsonl) + hc run ev-probe shows card', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  stubHost(on, clock, {
    // Snapshot, created, foreground: the fixture's later lines finish and remove t1d.
    lines: SAMPLE_LINES.slice(0, 3),
    toolResultStdout: CREATED_T1D,
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  await $.tool.call({
    tool: 'Bash',
    command: "hc run --bg --name ev-probe sh -c 'echo hi'",
  })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    const cardTitle = await ui.find({ type: 'Text', text: /ev-probe/ })
    expect(cardTitle?.text).toBe('ev-probe')
    await ui.unmount()
  }
})

test('3. pressing Peek on a session card shows Live tail on desktop and terminal', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const agent = makeTerminal({
    address: 't2a',
    name: 'worker-a',
    app: 'claude',
    state: 'working',
    msg: 'Running suite',
    createdMs: 9000,
  })
  stubHost(on, clock, {
    lines: [snapLine(10, []), eventLine(11, 't2a', 'created', agent)],
    tailStdout: 'alpha output\nbeta output\n',
    toolResultStdout: JSON.stringify({ address: 't2a', name: 'worker-a' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name worker-a claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /worker-a/ }))?.text).toBe('worker-a')
    const btnBefore = await ui.find({ key: 'peek-t2a', type: 'Button' })
    expect(btnBefore?.props.label).toBe('Live')
    if (surface === 'desktop') {
      const offPill = (await ui.findAll({ type: 'Svg' })).find(s => s.props.alt === 'Live' && s.props.height === 24)
      expect(offPill).toBeDefined()
    } else {
      expect(JSON.stringify(btnBefore?.children)).toContain('Live')
    }
    await ui.press({ key: 'peek-t2a' })
    await clock.settle()

    const btnAfter = await ui.find({ key: 'peek-t2a', type: 'Button' })
    expect(btnAfter?.props.label).toBe('Hide live')
    if (surface === 'desktop') {
      const onPill = (await ui.findAll({ type: 'Svg' })).find(s => s.props.alt === '● Live' && s.props.height === 24)
      expect(onPill).toBeDefined()
      expect(String(onPill?.props.source)).toContain('#15803D')
      expect(String(onPill?.props.source)).toContain('prefers-reduced-motion')
    } else {
      expect(JSON.stringify(btnAfter?.children)).toContain('● Live')
    }
    const tail = await ui.find({ type: 'Text', text: /alpha output/ })
    expect(tail?.text).toContain('beta output')

    // Hide peek again before mounting the next surface so state starts clean.
    await ui.press({ key: 'peek-t2a' })
    expect((await ui.find({ key: 'peek-t2a', type: 'Button' }))?.props.label).toBe('Live')
    await ui.unmount()
  }
})

test('4. All shows agents of other sessions with Adopt and excludes plain zsh shells', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const snapshot = JSON.parse(SAMPLE_LINES[0]) as { seq: number; terminals: unknown[] }
  const foreignAgent = makeTerminal({
    address: 't1f',
    name: 'gem-foreign',
    argv: ['antigravity'],
    program: 'antigravity',
    app: 'antigravity',
    state: 'idle',
    msg: 'Ready for work',
    createdMs: 9500,
  })
  stubHost(on, clock, {
    lines: [snapLine(snapshot.seq, [...snapshot.terminals, foreignAgent])],
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    await ui.press({ key: 'scope-all' })

    expect((await ui.find({ type: 'Text', text: /^other chat$/ }))?.text).toBe('other chat')
    expect((await ui.find({ type: 'Text', text: /gem-foreign/ }))?.text).toBe('gem-foreign')
    expect((await ui.find({ key: 'adopt-t1f', type: 'Button' }))?.props.label).toBe('Adopt')
    expect(await ui.find({ type: 'Text', text: /\bzsh\b|t5|t13|demo-app/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('5. AbovePrompt defers to next when session has no agents and draws summary once active', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const agent = makeTerminal({
    address: 't2b',
    name: 'band-bot',
    app: 'claude',
    state: 'working',
    msg: 'Indexing',
    createdMs: 9000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [agent])],
    toolResultStdout: JSON.stringify({ address: 't2b', name: 'band-bot' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  // Before any session agent is adopted, AbovePrompt defers to next.
  for (const surface of SURFACES) {
    const emptyBand = await $.ui.mount({
      plugin: PLUGIN,
      component: 'AbovePrompt',
      surface,
      props: ABOVE_PROPS,
    })
    expect(await emptyBand.keepsBeneath()).toBe(true)
    await emptyBand.unmount()
  }

  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name band-bot claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const activeBand = await $.ui.mount({
      plugin: PLUGIN,
      component: 'AbovePrompt',
      surface,
      props: ABOVE_PROPS,
    })
    expect(await activeBand.keepsBeneath()).toBe(false)
    if (surface === 'desktop') {
      expect((await activeBand.findAll({ type: 'Svg' })).some(s => s.props.alt === '0 of 1 done')).toBe(true)
      expect((await activeBand.findAll({ type: 'Svg' })).some(s => s.props.alt === 'Open Agents Hub')).toBe(true)
    } else {
      expect(await activeBand.find({ type: 'Text', text: /^0 of 1 done$/ })).toBeDefined()
    }
    expect((await activeBand.find({ key: 'open-sidebar', type: 'Button' }))?.props.label).toBe(
      surface === 'desktop' ? 'Open Agents Hub' : 'Open ↗',
    )
    await activeBand.unmount()
  }
})

test('6. blocked agent shows Answer and no Send… button on desktop and terminal', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const blocked = makeTerminal({
    address: 't3b',
    name: 'blocked-bot',
    app: 'claude',
    state: 'blocked',
    kind: 'permission',
    msg: 'Approve git push?',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(20, [blocked])],
    toolResultStdout: JSON.stringify({ address: 't3b', name: 'blocked-bot' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name blocked-bot claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    const answerBtn = await ui.find({ key: 'answer-t3b', type: 'Button' })
    expect(answerBtn?.props.label).toBe('Answer')
    expect(await ui.find({ type: 'Button', text: /Message/ })).toBeUndefined()
    expect(await ui.find({ key: 'menu-t3b' })).toBeUndefined()

    // Pressing Answer opens Live with its green toggle pill and text field
    await ui.press({ key: 'answer-t3b' })
    await clock.settle()
    expect((await ui.find({ key: 'peek-t3b', type: 'Button' }))?.props.label).toBe('Hide live')
    expect((await ui.find({ key: 'type-t3b', type: 'Input' }))?.props.submitLabel).toBe('↑')
    await ui.press({ key: 'peek-t3b' })
    await ui.unmount()
  }
})

const AGY_NEON_SCREEN = [
  '    ▀▀▀▀▀▀▀▀      Gemini 4 Neon (Medium)',
  '────────────────────────────────────────────────────────────────',
  '> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)',
  '────────────────────────────────────────────────────────────────',
  '? for shortcuts                               auto · Gemini 4 Neon · medium',
  '[hc] incomplete: older output may be missing',
].join('\n')

const CLAUDE_OPUS_SCREEN = [
  ' ▐▛███▛█   Claude Code v2.1.347',
  '▝▜██████▀  Opus 5.5 with high effort · Claude Pro',
  ' ▝▝   ▝▝   ~/code/demo-app',
  '────────────────────────────────────────────────────────────────',
  '  ⏵⏵ auto mode on (shift+tab to cycle)',
].join('\n')

test('7. working + done session agents render uppercase ACTIVE and IDLE section headings', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const working = makeTerminal({
    address: 't4w',
    name: 'worker-1',
    app: 'claude',
    state: 'working',
    msg: 'Editing',
    createdMs: 9200,
  })
  const done = makeTerminal({
    address: 't4d',
    name: 'done-1',
    app: 'claude',
    state: 'done',
    msg: 'Completed',
    createdMs: 9100,
  })
  stubHost(on, clock, {
    lines: [snapLine(30, [working, done])],
    toolResultStdout: cmd =>
      JSON.stringify(cmd.includes('worker-1') ? { address: 't4w', name: 'worker-1' } : { address: 't4d', name: 'done-1' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name worker-1 claude' })
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name done-1 claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /^ACTIVE$/ }))?.text).toBe('ACTIVE')
    expect((await ui.find({ type: 'Text', text: /^IDLE$/ }))?.text).toBe('IDLE')
    expect((await ui.find({ type: 'Text', text: /worker-1/ }))?.text).toBe('worker-1')
    expect((await ui.find({ type: 'Text', text: /done-1/ }))?.text).toBe('done-1')
    expect(await ui.find({ type: 'Button', text: /Message/ })).toBeUndefined()
    expect(await ui.find({ key: 'send-t4w' })).toBeUndefined()
    expect(await ui.find({ key: 'send-t4d' })).toBeUndefined()
    await ui.unmount()
  }
})

test('8. desktop card draws pet Svg at width 32', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const agent = makeTerminal({
    address: 't5a',
    name: 'pet-bot',
    app: 'claude',
    state: 'working',
    msg: 'Thinking',
    createdMs: 9000,
  })
  stubHost(on, clock, {
    lines: [snapLine(40, [agent])],
    toolResultStdout: JSON.stringify({ address: 't5a', name: 'pet-bot' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name pet-bot claude' })
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  const svgs = await ui.findAll({ type: 'Svg' })
  const petSvgEl = svgs.find(s => String(s.props.alt).startsWith('pet-bot:'))
  expect(petSvgEl).toBeDefined()
  expect(petSvgEl?.props.width).toBe(32)
  expect(petSvgEl?.props.height).toBe(32)
  await ui.unmount()
})

test('9. card shows Gemini/Claude fallback before hc read lands, then parsed meta line', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const gemAgent = makeTerminal({
    address: 't6g',
    name: 'gem-meta',
    argv: ['agy'],
    program: 'agy',
    app: 'antigravity',
    state: 'working',
    msg: 'Checking',
    createdMs: 9200,
  })
  const claudeAgent = makeTerminal({
    address: 't6c',
    name: 'cld-meta',
    argv: ['claude'],
    program: 'claude',
    app: 'claude',
    state: 'working',
    msg: 'Coding',
    createdMs: 9100,
  })
  stubHost(on, clock, {
    lines: [snapLine(50, [gemAgent, claudeAgent])],
    metaByAddr: {
      t6g: AGY_NEON_SCREEN,
      t6c: CLAUDE_OPUS_SCREEN,
    },
    metaDelayMs: 500,
    toolResultStdout: cmd =>
      JSON.stringify(cmd.includes('gem-meta') ? { address: 't6g', name: 'gem-meta' } : { address: 't6c', name: 'cld-meta' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name gem-meta agy' })
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name cld-meta claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /^Gemini$/ }))?.text).toBe('Gemini')
    expect((await ui.find({ type: 'Text', text: /^Claude$/ }))?.text).toBe('Claude')
    expect(await ui.find({ type: 'Text', text: /Gemini 4 Neon · medium · auto/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Opus 5\.5 · high · auto/ })).toBeUndefined()
    await ui.unmount()
  }

  await clock.advance(1500)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /Gemini 4 Neon · medium · auto/ }))?.text).toBe(
      'Gemini 4 Neon · medium · auto',
    )
    expect((await ui.find({ type: 'Text', text: /Opus 5\.5 · high · auto/ }))?.text).toBe(
      'Opus 5.5 · high · auto',
    )
    await ui.unmount()
  }
})

test('10. AbovePrompt names the agent that needs you and counts all four', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const agents = [
    makeTerminal({ address: 't7a', name: 'b1', app: 'claude', state: 'blocked', msg: 'Confirm', createdMs: 9400 }),
    makeTerminal({ address: 't7b', name: 'w1', app: 'claude', state: 'working', msg: 'Run 1', createdMs: 9300 }),
    makeTerminal({ address: 't7c', name: 'w2', app: 'claude', state: 'working', msg: 'Run 2', createdMs: 9200 }),
    makeTerminal({ address: 't7d', name: 'i1', app: 'claude', state: 'done', msg: 'Ready', createdMs: 9100 }),
  ]
  stubHost(on, clock, {
    lines: [snapLine(60, agents)],
    toolResultStdout: JSON.stringify(agents.map(a => ({ address: a.address, name: a.name }))),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const band = await $.ui.mount({
      plugin: PLUGIN,
      component: 'AbovePrompt',
      surface,
      props: ABOVE_PROPS,
    })
    if (surface === 'desktop') {
      expect((await band.findAll({ type: 'Svg' })).some(s => s.props.alt === 'b1 needs you')).toBe(true)
    } else {
      expect(await band.find({ type: 'Text', text: /^b1 needs you$/ })).toBeDefined()
    }
    expect(await band.find({ type: 'Text', text: /^×4$/ })).toBeDefined()
    await band.press({ key: 'open-sidebar' })
    await band.unmount()
  }
})

test('11. cards omit turn count, chevron tray and Interrupt, and source tag carries herdr · address', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const agent = makeTerminal({
    address: 't25',
    name: 'calm-worker',
    app: 'claude',
    state: 'working',
    msg: 'Building the card',
    createdMs: 1797345999000,
  })
  stubHost(on, clock, {
    lines: [snapLine(70, [agent])],
    toolResultStdout: JSON.stringify({ address: 't25', name: 'calm-worker' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name calm-worker claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect(await ui.find({ type: 'Text', text: /\bturns?\b/i })).toBeUndefined()
    expect(await ui.find({ key: 'menu-t25' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', text: /Interrupt/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /started \d{2}:\d{2}/ })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /^herdr · t25$/ }))?.text).toBe('herdr · t25')
    await ui.unmount()
  }
})

test('12. Live panel omits duplicate ● Live header and shows last 32 lines · 1s with address', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const agent = makeTerminal({
    address: 't25',
    name: 'live-worker',
    app: 'claude',
    state: 'working',
    msg: 'Streaming logs',
    createdMs: 9000,
  })
  stubHost(on, clock, {
    lines: [snapLine(80, [agent])],
    tailStdout: 'line one\nline two\n',
    toolResultStdout: JSON.stringify({ address: 't25', name: 'live-worker' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name live-worker claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    await ui.press({ key: 'peek-t25' })
    await clock.settle()

    if (surface === 'desktop') {
      // Pill carries ● Live; no duplicate ● Live text header inside the panel
      expect(await ui.find({ type: 'Text', text: /^● Live$/ })).toBeUndefined()
      const onPill = (await ui.findAll({ type: 'Svg' })).find(s => s.props.alt === '● Live' && s.props.height === 24)
      expect(onPill).toBeDefined()
    } else {
      // Only the toggle button carries ● Live on terminal (no duplicate panel header)
      expect((await ui.findAll({ type: 'Text', text: /^● Live$/ })).length).toBe(1)
      const toggleBtn = await ui.find({ key: 'peek-t25', type: 'Button' })
      expect(toggleBtn?.props.label).toBe('Hide live')
    }
    expect((await ui.find({ type: 'Text', text: /^last 32 lines · 1s$/ }))?.text).toBe('last 32 lines · 1s')
    expect((await ui.find({ type: 'Text', text: /^t25$/ }))?.text).toBe('t25')

    await ui.press({ key: 'peek-t25' })
    await ui.unmount()
  }
})

test('13. blocked card draws hazard-stripe Svg on desktop and uppercase NEEDS YOU section label', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const blocked = makeTerminal({
    address: 't8b',
    name: 'perm-bot',
    app: 'claude',
    state: 'blocked',
    kind: 'permission',
    msg: 'Trust this folder?',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(90, [blocked])],
    toolResultStdout: JSON.stringify({ address: 't8b', name: 'perm-bot' }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name perm-bot claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /^NEEDS YOU$/ }))?.text).toBe('NEEDS YOU')
    expect((await ui.find({ type: 'Text', text: /NEEDS YOU/ }))?.text).toBeDefined()
    if (surface === 'desktop') {
      const svgs = await ui.findAll({ type: 'Svg' })
      const stripe = svgs.find(s => s.props.height === 4 && String(s.props.source).includes('<pattern'))
      expect(stripe).toBeDefined()
      const rule = svgs.find(s => s.props.height === 1 && String(s.props.source).includes('prefers-color-scheme: dark'))
      expect(rule).toBeDefined()
    }
    await ui.unmount()
  }
})

test('14. blocked screen with ❯ 1. Yes / 2. No yields two choice buttons and sends hc keys on press', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  const ranKeys: string[][] = []
  const blocked = makeTerminal({
    address: 't9b',
    name: 'trust-bot',
    app: 'claude',
    state: 'blocked',
    kind: 'permission',
    msg: 'Trust this folder?',
    createdMs: 9200,
  })
  stubHost(on, clock, {
    lines: [snapLine(100, [blocked])],
    tailStdout: [
      ' Trust this folder?',
      ' ❯ 1. Yes',
      '   2. No',
      ' Enter to confirm · Esc to cancel',
    ].join('\n'),
    toolResultStdout: JSON.stringify({ address: 't9b', name: 'trust-bot' }),
    onRun: argv => {
      if (argv[1] === 'keys') ranKeys.push([...argv])
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name trust-bot claude' })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    const ans = await ui.find({ key: 'answer-t9b', type: 'Button' })
    if (ans) {
      await ui.press({ key: 'answer-t9b' })
      await clock.settle()
    }

    const c1 = await ui.find({ key: 'choice-t9b-1', type: 'Button' })
    const c2 = await ui.find({ key: 'choice-t9b-2', type: 'Button' })
    expect(c1?.props.label).toBe('1 Yes')
    expect(c1?.props.variant).toBe('primary')
    expect(c2?.props.label).toBe('2 No')
    expect(c2?.props.variant).toBe('secondary')

    const press = ui.press({ key: 'choice-t9b-1' })
    await clock.advance(200)
    await press
    expect(ranKeys.some(cmd => cmd[1] === 'keys' && cmd[2] === 't9b' && cmd[3] === '1')).toBe(true)

    const peek = await ui.find({ key: 'peek-t9b', type: 'Button' })
    if (peek) await ui.press({ key: 'peek-t9b' })
    await ui.unmount()
  }
})

test('15. a Claude subagent gets a card with its meta line, then its tool calls in Live, then DONE', async ($, on) => {
  const clock = mock.clock(on, { now: 50_000 })
  stubHost(on, clock, { lines: SAMPLE_LINES.slice(0, 1), toolResultStdout: '' })
  // The engine's side: a spawn starts agent a1 on Opus; the list reports it running.
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  on('agent.list', async () => ({ value: [
    {
      id: 'a1', description: 'Scan the repo', type: 'Explore', status: 'running', kind: 'local_agent',
      taskStatus: 'running', label: 'Scan the repo', startTime: 50_000, cwd: '/tmp', model: 'claude-opus-5-5',
      effort: 'high', tokenCount: 12_345,
    },
  ] }) as never)
  on('tool.call', async () => ({ result: { stdout: '', stderr: '', interrupted: false } }) as never)
  on('agent.report', async ($, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Scan', description: 'Scan the repo' } as never)
  await clock.advance(2_100)
  await clock.settle()
  await $.tool.call({ tool: 'Read', file_path: '/tmp/work/src/register.tsx', agentId: 'a1' } as never)
  await clock.settle()

  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'Pane', requestId: PANE_ID, surface: 'desktop', props: PANE_PROPS })
  expect((await ui.find({ type: 'Text', text: /^Scan the repo$/ }))?.text).toBe('Scan the repo')
  const meta = await ui.find({ type: 'Text', text: /^Subagent · / })
  expect(meta?.text).toContain('Opus 5.5')
  expect(meta?.text).toContain('Explore')
  expect(meta?.text).toContain('12.3k tokens')
  expect(await ui.find({ type: 'Button', text: /Open in Herdr/ })).toBeUndefined()
  await ui.press({ key: 'peek-sub:a1' })
  expect((await ui.find({ type: 'Text', text: /Read · register\.tsx/ }))?.text).toContain('Read · register.tsx')

  await $.agent.report({ agentId: 'a1', subagentType: 'Explore', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'ok' } as never)
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /1 finished/ }))?.text).toContain('1 finished')
  await ui.unmount()
})

const AGY_USAGE_SAMPLE = JSON.stringify({
  status: 'SUCCESS',
  command: {
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-5h', window: '5h', remaining_fraction: 0.72, reset_time: '2026-12-15T16:12:00Z' },
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.64, reset_time: '2026-12-19T21:00:00Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: '3p-5h', window: '5h', remaining_fraction: 1.0 },
            { id: '3p-weekly', window: 'weekly', remaining_fraction: 0.9, reset_time: '2026-12-19T21:00:00Z' },
          ],
        },
      ],
    },
  },
})

test('16. quota rows render from session.measure and agy usage, expand with resets/extra/limit note, and refresh', async ($, on) => {
  const now = Date.parse('2026-12-15T15:00:00Z')
  const clock = mock.clock(on, { now })
  let agyCalls = 0
  stubHost(on, clock, {
    lines: SAMPLE_LINES.slice(0, 1),
    agyUsageStdout: () => {
      agyCalls += 1
      return AGY_USAGE_SAMPLE
    },
  })
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(agyCalls).toBe(1)

  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 20, resetsAt: '2026-12-15T16:12:00Z' },
      { kind: 'seven_day', percentUsed: 35, resetsAt: '2026-12-19T21:00:00Z' },
    ],
    changed: ['rateLimits'],
  })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })

    expect((await ui.find({ type: 'Text', text: /^QUOTA$/ }))?.text).toBe('QUOTA')
    // Two labelled progress bars (5-hour limit and Weekly) per provider with NN% used
    expect((await ui.findAll({ type: 'Text', text: /^5-hour limit$/ })).length).toBeGreaterThanOrEqual(2)
    expect((await ui.findAll({ type: 'Text', text: /^Weekly$/ })).length).toBeGreaterThanOrEqual(2)
    expect((await ui.find({ type: 'Text', text: /^20% used$/ }))?.text).toBe('20% used')
    expect((await ui.find({ type: 'Text', text: /^35% used$/ }))?.text).toBe('35% used')
    expect((await ui.find({ type: 'Text', text: /^28% used$/ }))?.text).toBe('28% used')
    expect((await ui.find({ type: 'Text', text: /^36% used$/ }))?.text).toBe('36% used')
    if (surface === 'desktop') {
      const barSvgs = (await ui.findAll({ type: 'Svg' })).filter(s => s.props.height === 6 && String(s.props.alt).endsWith('% used'))
      expect(barSvgs.length).toBe(6) // 2 per provider + the used Claude·GPT pool
    }
    // Always expanded: reset times, source/age lines and the extra pool show without a toggle
    expect(await ui.find({ key: 'quota-toggle' })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /^Resets (at )?/ }))?.text).toMatch(/^Resets /)
    expect((await ui.find({ type: 'Text', text: /^5-hour limit$/ }))?.text).toBe('5-hour limit')
    expect((await ui.find({ type: 'Text', text: /Claude and GPT models/ }))?.text).toBe('Claude and GPT models')
    expect((await ui.find({ type: 'Text', text: /session · just now/ }))?.text).toBe('session · just now')

    // Press Refresh once on desktop
    if (surface === 'desktop') {
      await ui.press({ key: 'quota-refresh' })
      await clock.settle()
      expect(agyCalls).toBe(2)
    }

    await ui.unmount()
  }

  // Claude hits 100% used -> expanded shows limitSentence
  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 100, resetsAt: '2026-12-15T16:12:00Z' },
      { kind: 'seven_day', percentUsed: 35, resetsAt: '2026-12-19T21:00:00Z' },
    ],
    changed: ['rateLimits'],
  })
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  const sentence = await ui.find({ type: 'Text', text: /Claude is out until .*Antigravity has room\./ })
  expect(sentence).toBeDefined()
  await ui.unmount()
})

test('17. cards show herdr and claude source tags, and missing agy omits the Antigravity quota block', async ($, on) => {
  const clock = mock.clock(on, { now: 60_000 })
  const agent = makeTerminal({
    address: 't17',
    name: 'herdr-worker',
    app: 'claude',
    state: 'working',
    msg: 'Coding',
    createdMs: 59_000,
  })
  stubHost(on, clock, {
    lines: [snapLine(10, [agent])],
    toolResultStdout: JSON.stringify({ address: 't17', name: 'herdr-worker' }),
  })
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'sub17' }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name herdr-worker claude' })
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Check files', description: 'claude-worker' } as never)
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /^herdr · t17$/ }))?.text).toBe('herdr · t17')
    expect((await ui.find({ type: 'Text', text: /^claude$/ }))?.text).toBe('claude')
    expect(await ui.find({ key: 'qprov-agy' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^Antigravity$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /agy not found/ })).toBeUndefined()
    expect((await ui.findAll({ type: 'Text', text: /^—$/ })).length).toBe(2)
    await ui.unmount()
  }
})

test('18. subagent Open button calls $.ui.view, reports deny with say(), and Live shows streamed text', async ($, on) => {
  const clock = mock.clock(on, { now: 70_000 })
  const viewCalls: unknown[] = []
  let denyNext = false
  stubHost(on, clock, { lines: SAMPLE_LINES.slice(0, 1) })
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'sub18' }))
  on('ui.view', (_, e) => {
    viewCalls.push(e)
    return { value: denyNext ? { deny: 'transcript unavailable' } : {} }
  })
  on('tool.call', async () => ({ result: { stdout: '', stderr: '', interrupted: false } }) as never)
  on('turn.step', async function* (_, e) {
    yield { kind: 'text' as const, index: 0, text: 'Scanning repository files...\nFound 3 targets.' }
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'Scanning repository files...\nFound 3 targets.',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: null,
    }
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Scan', description: 'stream-sub' } as never)
  await clock.settle()

  // Feed streamed text via turn.step and a tool call
  const step = $.turn.step({
    turnId: 'turn-18',
    index: 0,
    model: 'claude-opus-5-5',
    messageCount: 1,
    agentId: 'sub18',
  })
  for await (const _chunk of step) {
    // consume stream
  }
  await step.result
  await $.tool.call({ tool: 'Read', file_path: '/tmp/work/src/quota.ts', agentId: 'sub18' } as never)
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })

  // Open button exists and calls $.ui.view({ agentId: 'sub18' })
  const openBtn = await ui.find({ key: 'open-sub:sub18', type: 'Button' })
  expect(openBtn?.props.label).toBe('Open')
  await ui.press({ key: 'open-sub:sub18' })
  await clock.settle()
  expect(viewCalls).toEqual([{ agentId: 'sub18' }])

  // On { deny }, say() flashes the reason in AbovePrompt
  denyNext = true
  await ui.press({ key: 'open-sub:sub18' })
  await clock.settle()
  const band = await $.ui.mount({
    plugin: PLUGIN,
    component: 'AbovePrompt',
    surface: 'desktop',
    props: ABOVE_PROPS,
  })
  expect((await band.find({ type: 'Text', text: /transcript unavailable/ }))?.text).toContain('transcript unavailable')
  await band.unmount()

  // Live preview shows streamed text above the tool-call log
  await ui.press({ key: 'peek-sub:sub18' })
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /Scanning repository files/ }))?.text).toContain('Found 3 targets.')
  expect((await ui.find({ type: 'Text', text: /Read · quota\.ts/ }))?.text).toContain('Read · quota.ts')
  await ui.unmount()
})

test('19. AbovePrompt counts agents that ended meanwhile as done, and defers when only finished remain', async ($, on) => {
  const clock = mock.clock(on, { now: 80_000 })
  const activeAgent = makeTerminal({
    address: 't19a',
    name: 'still-live',
    app: 'claude',
    state: 'working',
    msg: 'Working',
    createdMs: 79_000,
  })
  const doneAgent = {
    ...makeTerminal({
      address: 't19f',
      name: 'already-exited',
      app: 'claude',
      state: 'done',
      msg: 'Done',
      createdMs: 78_000,
    }),
    state: 'finished',
    exit_code: 0,
    finished_ms: 79_500,
  }
  stubHost(on, clock, {
    lines: [snapLine(1, [activeAgent, doneAgent])],
    toolResultStdout: JSON.stringify([
      { address: 't19a', name: 'still-live' },
      { address: 't19f', name: 'already-exited' },
    ]),
  })
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'sub19' }))
  on('agent.report', async (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Check', description: 'sub-done' } as never)
  await $.agent.report({
    agentId: 'sub19',
    subagentType: 'Explore',
    provider: { plugin: 'engine', tier: 'core' },
    status: 'completed',
    text: 'done',
  } as never)
  await clock.settle()

  // With 1 active Herdr agent + 1 exited Herdr agent + 1 completed subagent:
  // AbovePrompt shows 2 of 3 done.
  for (const surface of SURFACES) {
    const band = await $.ui.mount({
      plugin: PLUGIN,
      component: 'AbovePrompt',
      surface,
      props: ABOVE_PROPS,
    })
    expect(await band.keepsBeneath()).toBe(false)
    // The two that ended meanwhile count as done, but are never named.
    if (surface === 'desktop') {
      const source = String((await band.findAll({ type: 'Svg' })).find(s => / done$/.test(String(s.props.alt)))?.props.source)
      expect(source).toContain('2 of 3 done')
      expect(source).not.toContain('already-exited')
      expect(source).not.toContain('sub-done')
    } else {
      expect(await band.find({ type: 'Text', text: /^2 of 3 done$/ })).toBeDefined()
    }
    await band.unmount()
  }
})

test('20. AbovePrompt returns next(e) when only finished agents remain (unless a flash is showing)', async ($, on) => {
  const clock = mock.clock(on, { now: 90_000 })
  const exited = {
    ...makeTerminal({
      address: 't20f',
      name: 'exited-only',
      app: 'claude',
      state: 'done',
      createdMs: 88_000,
    }),
    state: 'finished',
    exit_code: 0,
    finished_ms: 89_000,
  }
  stubHost(on, clock, {
    lines: [snapLine(1, [exited])],
    toolResultStdout: JSON.stringify({ address: 't20f', name: 'exited-only' }),
  })
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'sub20' }))
  on('agent.report', async (_, e) => ({ text: e.text }))
  on('ui.view', () => ({ value: { deny: 'closed view' } }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name exited-only claude' })
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Check', description: 'sub20-done' } as never)
  await $.agent.report({
    agentId: 'sub20',
    subagentType: 'Explore',
    provider: { plugin: 'engine', tier: 'core' },
    status: 'failed',
    text: 'err',
  } as never)
  await clock.advance(7_000) // clear exit flash
  await clock.settle()

  for (const surface of SURFACES) {
    const band = await $.ui.mount({
      plugin: PLUGIN,
      component: 'AbovePrompt',
      surface,
      props: ABOVE_PROPS,
    })
    expect(await band.keepsBeneath()).toBe(true)
    await band.unmount()
  }

  // Trigger a flash while only finished agents exist: AbovePrompt renders flash alone, no summary/band
  const pane = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await pane.press({ key: 'finished-toggle' })
  await pane.press({ key: 'open-sub:sub20' })
  await clock.settle()
  const bandFlash = await $.ui.mount({
    plugin: PLUGIN,
    component: 'AbovePrompt',
    surface: 'desktop',
    props: ABOVE_PROPS,
  })
  expect(await bandFlash.keepsBeneath()).toBe(false)
  expect((await bandFlash.find({ type: 'Text', text: /closed view/ }))?.text).toContain('closed view')
  expect(await bandFlash.find({ type: 'Text', text: /finished/ })).toBeUndefined()
  expect(await bandFlash.find({ type: 'Svg' })).toBeUndefined()
  await bandFlash.unmount()
  await pane.unmount()
})

test('21. corner × on idle own Herdr card runs kill then rm, drops card, flashes Removed, and logs removal', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const ran: string[][] = []
  const idle = makeTerminal({
    address: 't21i',
    name: 'live-gemini',
    app: 'antigravity',
    state: 'idle',
    msg: 'Waiting',
    createdMs: 1797345999000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [idle])],
    toolResultStdout: JSON.stringify({ address: 't21i', name: 'live-gemini' }),
    onRun: argv => {
      if (argv[1] === 'kill' || argv[1] === 'rm') ran.push([...argv])
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name live-gemini agy' })
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  const chip = await ui.find({ key: 'end-t21i', type: 'Button' })
  expect(chip).toBeDefined()
  const chipSvg = (await ui.findAll({ type: 'Svg' })).find(s => s.props.width === 18 && s.props.height === 18)
  expect(chipSvg).toBeDefined()

  await ui.press({ key: 'end-t21i' })
  await clock.settle()

  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t21i', 'rm t21i'])
  expect(await ui.find({ key: 'end-t21i' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^removed live-gemini · \d{2}:\d{2}$/ }))?.text).toMatch(
    /^removed live-gemini · \d{2}:\d{2}$/,
  )

  const band = await $.ui.mount({
    plugin: PLUGIN,
    component: 'AbovePrompt',
    surface: 'desktop',
    props: ABOVE_PROPS,
  })
  expect((await band.find({ type: 'Text', text: /Removed live-gemini/ }))?.text).toContain('Removed live-gemini')
  await band.unmount()
  await ui.unmount()
})

test('22. corner ■ on working card and × on foreign card always require in-card confirm', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const ran: string[][] = []
  const working = makeTerminal({
    address: 't22w',
    name: 'work-bot',
    app: 'claude',
    state: 'working',
    msg: 'Editing',
    createdMs: 1797345999000,
  })
  const foreignIdle = makeTerminal({
    address: 't22f',
    name: 'other-idle',
    app: 'antigravity',
    state: 'idle',
    msg: 'Ready',
    createdMs: 1797345999000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [working, foreignIdle])],
    toolResultStdout: JSON.stringify({ address: 't22w', name: 'work-bot' }),
    onRun: argv => {
      if (argv[1] === 'kill' || argv[1] === 'rm') ran.push([...argv])
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name work-bot claude' })
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await ui.press({ key: 'scope-all' })

  // Press ■ on working own card: must open confirm and NOT kill/rm yet
  await ui.press({ key: 'end-t22w' })
  await clock.settle()
  expect(ran).toEqual([])
  expect((await ui.find({ type: 'Text', text: /Stop & remove work-bot\?/ }))?.text).toBe('Stop & remove work-bot?')
  expect((await ui.find({ key: 'confirm-end-t22w', type: 'Button' }))?.props.label).toBe('Stop & remove')

  // Cancel closes confirm without running kill/rm
  await ui.press({ key: 'cancel-end-t22w' })
  await clock.settle()
  expect(await ui.find({ key: 'confirm-end-t22w' })).toBeUndefined()
  expect(ran).toEqual([])

  // Confirming runs kill then rm
  await ui.press({ key: 'end-t22w' })
  await ui.press({ key: 'confirm-end-t22w' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t22w', 'rm t22w'])

  // Foreign idle card: never one-press, always opens confirm first
  await ui.press({ key: 'end-t22f' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t22w', 'rm t22w'])
  expect((await ui.find({ type: 'Text', text: /Remove other-idle\?/ }))?.text).toBe('Remove other-idle?')
  await ui.press({ key: 'confirm-end-t22f' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t22w', 'rm t22w', 'kill t22f', 'rm t22f'])
  await ui.unmount()
})

test('23. End all idle confirms and ends own idle agents while skipping working and foreign agents', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const ran: string[][] = []
  const working = makeTerminal({
    address: 't23w',
    name: 'keep-working',
    app: 'claude',
    state: 'working',
    msg: 'Busy',
    createdMs: 1797345999000,
  })
  const idle1 = makeTerminal({
    address: 't23a',
    name: 'idle-one',
    app: 'claude',
    state: 'idle',
    msg: 'Done',
    createdMs: 1797345999000,
  })
  const idle2 = makeTerminal({
    address: 't23b',
    name: 'idle-two',
    app: 'antigravity',
    state: 'done',
    msg: 'Ready',
    createdMs: 1797345999000,
  })
  const foreignIdle = makeTerminal({
    address: 't23x',
    name: 'foreign-idle',
    app: 'antigravity',
    state: 'idle',
    msg: 'Other session',
    createdMs: 1797345999000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [working, idle1, idle2, foreignIdle])],
    toolResultStdout: JSON.stringify([
      { address: 't23w', name: 'keep-working' },
      { address: 't23a', name: 'idle-one' },
      { address: 't23b', name: 'idle-two' },
    ]),
    onRun: argv => {
      if (argv[1] === 'kill' || argv[1] === 'rm') ran.push([...argv])
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await ui.press({ key: 'scope-all' })

  expect((await ui.find({ key: 'end-all-idle', type: 'Button' }))?.props.label).toBe('End all idle')
  await ui.press({ key: 'end-all-idle' })
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /^End 2 idle agents\?$/ }))?.text).toBe('End 2 idle agents?')
  expect(ran).toEqual([])

  await ui.press({ key: 'confirm-end-idle' })
  await clock.settle()

  // Only own idle agents t23a & t23b were killed/removed; working t23w and foreign t23x remain untouched
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t23a', 'rm t23a', 'kill t23b', 'rm t23b'])
  expect((await ui.find({ type: 'Text', text: /^keep-working$/ }))?.text).toBe('keep-working')
  expect((await ui.find({ type: 'Text', text: /^foreign-idle$/ }))?.text).toBe('foreign-idle')
  await ui.unmount()
})

test('24. running Claude subagent ■ confirms and calls TaskStop; deny keeps card and flashes reason', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const stopCalls: unknown[] = []
  let denyStop = true
  stubHost(on, clock, { lines: SAMPLE_LINES.slice(0, 1) })
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'sub24' }))
  on('tool.call', { tool: 'TaskStop' }, (_, e) => {
    stopCalls.push(e.task_id)
    if (denyStop) return { deny: 'stop refused by policy' }
    return { result: { message: 'stopped' } } as never
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Scan', description: 'scan-sub' } as never)
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await ui.press({ key: 'end-sub:sub24' })
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /^Stop scan-sub\?$/ }))?.text).toBe('Stop scan-sub?')

  // Denied: keeps card and flashes reason
  await ui.press({ key: 'confirm-end-sub:sub24' })
  await clock.settle()
  expect(stopCalls).toEqual(['sub24'])
  expect((await ui.find({ type: 'Text', text: /^scan-sub$/ }))?.text).toBe('scan-sub')
  const band = await $.ui.mount({
    plugin: PLUGIN,
    component: 'AbovePrompt',
    surface: 'desktop',
    props: ABOVE_PROPS,
  })
  expect((await band.find({ type: 'Text', text: /stop refused by policy/ }))?.text).toContain('stop refused by policy')
  await band.unmount()

  // Allowed: calls TaskStop and dismisses card
  denyStop = false
  await ui.press({ key: 'end-sub:sub24' })
  await ui.press({ key: 'confirm-end-sub:sub24' })
  await clock.settle()
  expect(stopCalls).toEqual(['sub24', 'sub24'])
  expect(await ui.find({ key: 'end-sub:sub24' })).toBeUndefined()
  await ui.unmount()
})

test('25. end_agent tool ends idle own agent (flashing + logging) and refuses working or foreign agents', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const ran: string[][] = []
  const registeredTools: Record<string, unknown>[] = []
  const working = makeTerminal({
    address: 't25w',
    name: 'busy-agent',
    app: 'claude',
    state: 'working',
    msg: 'Working',
    createdMs: 1797345999000,
  })
  const idle = makeTerminal({
    address: 't25i',
    name: 'idle-agent',
    app: 'antigravity',
    state: 'idle',
    msg: 'Done',
    createdMs: 1797345999000,
  })
  const foreign = makeTerminal({
    address: 't25x',
    name: 'other-agent',
    app: 'claude',
    state: 'idle',
    msg: 'Foreign',
    createdMs: 1797345999000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [working, idle, foreign])],
    toolResultStdout: JSON.stringify([
      { address: 't25w', name: 'busy-agent' },
      { address: 't25i', name: 'idle-agent' },
    ]),
    onRun: argv => {
      if (argv[1] === 'kill' || argv[1] === 'rm') ran.push([...argv])
    },
    onToolRegister: spec => {
      registeredTools.push(spec)
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const reg = registeredTools.find(t => t.name === 'end_agent')
  expect(reg?.name).toBe('end_agent')
  expect(reg?.isDestructive).toBe(true)
  expect(reg?.isDeferred).toBe(false)

  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await clock.settle()

  // Refuse working agent
  const resWork = await $.tool.run({
    tool: 'mcp__agents-hub__end_agent',
    tool_use_id: 'tu-1',
    name: 'busy-agent',
  } as never)
  expect(resWork.deny).toContain('still working')
  expect(ran).toEqual([])

  // Refuse foreign agent
  const resForeign = await $.tool.run({
    tool: 'mcp__agents-hub__end_agent',
    tool_use_id: 'tu-2',
    name: 'other-agent',
  } as never)
  expect(resForeign.deny).toContain('not started by this session')
  expect(ran).toEqual([])

  // End idle own agent
  const resIdle = await $.tool.run({
    tool: 'mcp__agents-hub__end_agent',
    tool_use_id: 'tu-3',
    name: 'idle-agent',
  } as never)
  expect(resIdle.deny).toBeUndefined()
  expect(String(resIdle.result)).toContain('idle-agent')
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t25i', 'rm t25i'])
  await clock.settle()

  // Flash in AbovePrompt + removals log in Pane
  const band = await $.ui.mount({
    plugin: PLUGIN,
    component: 'AbovePrompt',
    surface: 'desktop',
    props: ABOVE_PROPS,
  })
  expect((await band.find({ type: 'Text', text: /● Claude ended idle-agent/ }))?.text).toContain(
    '● Claude ended idle-agent',
  )
  await band.unmount()

  const pane = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  expect((await pane.find({ type: 'Text', text: /idle-agent · ended by Claude/ }))?.text).toContain('ended by Claude')
  await pane.unmount()
})

test('25b. end_agent accepts several names: ends each independently, reports refusals, and still takes a single name', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const ran: string[][] = []
  const mk = (address: string, name: string, state: 'working' | 'idle') =>
    makeTerminal({ address, name, app: 'claude', state, msg: state, createdMs: 1797345999000 })
  stubHost(on, clock, {
    lines: [snapLine(1, [mk('t25a', 'alpha', 'idle'), mk('t25b', 'beta', 'idle'), mk('t25c', 'busy', 'working'), mk('t25d', 'gamma', 'idle')])],
    toolResultStdout: JSON.stringify([
      { address: 't25a', name: 'alpha' },
      { address: 't25b', name: 'beta' },
      { address: 't25c', name: 'busy' },
      { address: 't25d', name: 'gamma' },
    ]),
    onRun: argv => {
      if (argv[1] === 'kill' || argv[1] === 'rm') ran.push([...argv])
    },
  })
  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await clock.settle()
  const run = (input: Record<string, unknown>) =>
    $.tool.run({ tool: 'mcp__agents-hub__end_agent', tool_use_id: 'tu-m', ...input } as never)

  // Several names, all ended
  const all = await run({ names: ['alpha', 't25b'] })
  expect(all.deny).toBeUndefined()
  expect(String(all.result)).toContain('alpha')
  expect(String(all.result)).toContain('beta')
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t25a', 'rm t25a', 'kill t25b', 'rm t25b'])

  // Mix: working one refused, unknown refused, the idle one still ended
  ran.length = 0
  const mix = await run({ names: ['busy', 'nope', 'gamma'] })
  expect(mix.deny).toBeUndefined()
  expect(String(mix.result)).toMatch(/Ended: gamma/)
  expect(String(mix.result)).toMatch(/Refused: busy is still working/)
  expect(String(mix.result)).toMatch(/Refused: No agent "nope"/)
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['kill t25d', 'rm t25d'])

  // Everything refused denies; nothing given denies; legacy single name still ends
  ran.length = 0
  expect((await run({ names: ['busy'] })).deny).toContain('still working')
  expect((await run({ names: [] })).deny).toContain('Missing')
  expect(ran).toEqual([])
})

test('26. Live A omits generic key buttons, keeps choices + ↑ submit Input, Copy shows ✓ Copied, and blocked no-choice promotes callout', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const copied: { text: string; surface?: string }[] = []
  const sent: string[][] = []
  const numbered = makeTerminal({
    address: 't26n',
    name: 'choice-bot',
    app: 'claude',
    state: 'blocked',
    kind: 'permission',
    msg: 'Trust folder?',
    createdMs: 1797345999000,
  })
  const rawBlocked = makeTerminal({
    address: 't26r',
    name: 'tui-bot',
    app: 'claude',
    state: 'blocked',
    kind: 'question',
    msg: 'Select regions',
    createdMs: 1797345999000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [numbered, rawBlocked])],
    tailByAddr: {
      t26n: 'Trust folder?\n❯ 1. Yes\n  2. No\n',
      t26r: 'Select regions (Space to toggle):\n [x] us-central1\n',
    },
    toolResultStdout: JSON.stringify([
      { address: 't26n', name: 'choice-bot' },
      { address: 't26r', name: 'tui-bot' },
    ]),
    onRun: argv => {
      if (argv[1] === 'send') sent.push([...argv])
    },
    onCopy: e => {
      copied.push(e)
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })

  // Open Live on numbered-choice blocked agent
  await ui.press({ key: 'answer-t26n' })
  await clock.settle()

  // No generic key buttons
  expect(await ui.find({ key: 'key-t26n-up' })).toBeUndefined()
  expect(await ui.find({ key: 'key-t26n-enter' })).toBeUndefined()
  expect(await ui.find({ key: 'key-t26n-ctrl+c' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', text: /^Enter$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Button', text: /^\^C$/ })).toBeUndefined()

  // Parsed choice buttons kept
  expect((await ui.find({ key: 'choice-t26n-1', type: 'Button' }))?.props.label).toBe('1 Yes')
  expect((await ui.find({ key: 'choice-t26n-2', type: 'Button' }))?.props.label).toBe('2 No')

  // The field's own submit button carries the arrow; Enter / its press sends the text
  expect((await ui.find({ key: 'type-t26n', type: 'Input' }))?.props.submitLabel).toBe('↑')
  expect(await ui.find({ key: 'live-send-t26n', type: 'Button' })).toBeUndefined()
  const sendPress = ui.input({ key: 'type-t26n', text: 'looks good', kind: 'submit' })
  await clock.advance(200)
  await sendPress
  expect(sent.some(c => c[1] === 'send' && c.includes('t26n') && c.includes('looks good'))).toBe(true)

  // Quiet attach row with Copy -> ✓ Copied
  expect((await ui.find({ type: 'Text', text: /^Need terminal\?$/ }))?.text).toBe('Need terminal?')
  expect((await ui.find({ type: 'Text', text: /^hc attach t26n$/ }))?.text).toBe('hc attach t26n')
  expect((await ui.find({ key: 'copy-t26n', type: 'Button' }))?.props.label).toBe('Copy')
  await ui.press({ key: 'copy-t26n' })
  await clock.settle()
  expect(copied).toEqual([{ text: 'hc attach t26n', surface: 'desktop' }])
  expect((await ui.find({ key: 'copy-t26n', type: 'Button' }))?.props.label).toBe('✓ Copied')
  await clock.advance(2_100)
  await clock.settle()
  expect((await ui.find({ key: 'copy-t26n', type: 'Button' }))?.props.label).toBe('Copy')

  // Blocked with NO parsed choices promotes amber callout with command, Copy, and Open in Herdr ↗
  await ui.press({ key: 'answer-t26r' })
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /Terminal needs direct input/ }))?.text).toContain(
    'Terminal needs direct input',
  )
  expect((await ui.find({ type: 'Text', text: /^hc attach t26r$/ }))?.text).toBe('hc attach t26r')
  expect((await ui.find({ key: 'callout-open-t26r', type: 'Button' }))?.props.label).toBe('Open in Herdr ↗')
  await ui.press({ key: 'copy-t26r' })
  await clock.settle()
  expect((await ui.find({ key: 'copy-t26r', type: 'Button' }))?.props.label).toBe('✓ Copied')

  await ui.unmount()
})

test('27. corner × works on FINISHED cards (own one-press rm, subagent dismiss, foreign confirm) and Clear finished logs & scrubs', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const ran: string[][] = []
  const ownFin1 = {
    ...makeTerminal({ address: 't27a', name: 'fin-one', app: 'claude', state: 'done', createdMs: 1797345998000 }),
    state: 'finished',
    exit_code: 0,
    finished_ms: 1797345999000,
  }
  const ownFin2 = {
    ...makeTerminal({ address: 't27b', name: 'fin-two', app: 'claude', state: 'done', createdMs: 1797345998000 }),
    state: 'finished',
    exit_code: 0,
    finished_ms: 1797345999000,
  }
  const foreignFin = {
    ...makeTerminal({ address: 't27x', name: 'foreign-fin', app: 'antigravity', state: 'done', createdMs: 1797345998000 }),
    state: 'finished',
    exit_code: 0,
    finished_ms: 1797345999000,
  }
  stubHost(on, clock, {
    lines: [snapLine(1, [ownFin1, ownFin2, foreignFin])],
    toolResultStdout: JSON.stringify([
      { address: 't27a', name: 'fin-one' },
      { address: 't27b', name: 'fin-two' },
    ]),
    onRun: argv => {
      if (argv[1] === 'kill' || argv[1] === 'rm') ran.push([...argv])
    },
  })
  let subSeq = 0
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: `sub27-${++subSeq}` }))
  on('agent.report', async (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'One', description: 'sub-fin-1' } as never)
  await $.agent.report({ agentId: 'sub27-1', subagentType: 'Explore', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'ok' } as never)
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Two', description: 'sub-fin-2' } as never)
  await $.agent.report({ agentId: 'sub27-2', subagentType: 'Explore', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'ok' } as never)
  await clock.settle()

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await ui.press({ key: 'scope-all' })
  await ui.press({ key: 'finished-toggle' })
  await clock.settle()

  // Own exited Herdr card: one-press × runs hc rm ONLY (no kill) and logs removal
  expect(await ui.find({ key: 'end-t27a', type: 'Button' })).toBeDefined()
  await ui.press({ key: 'end-t27a' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['rm t27a'])
  expect(await ui.find({ key: 'end-t27a' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^removed fin-one · \d{2}:\d{2}$/ }))?.text).toBeDefined()

  // Finished subagent: one-press × dismisses and logs removal
  expect(await ui.find({ key: 'end-sub:sub27-1', type: 'Button' })).toBeDefined()
  await ui.press({ key: 'end-sub:sub27-1' })
  await clock.settle()
  expect(await ui.find({ key: 'end-sub:sub27-1' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^removed sub-fin-1 · \d{2}:\d{2}$/ }))?.text).toBeDefined()

  // Foreign exited Herdr card: × opens in-card confirm first, then runs hc rm ONLY
  await ui.press({ key: 'end-t27x' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['rm t27a'])
  expect((await ui.find({ type: 'Text', text: /^Remove foreign-fin\?$/ }))?.text).toBe('Remove foreign-fin?')
  await ui.press({ key: 'confirm-end-t27x' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['rm t27a', 'rm t27x'])
  expect((await ui.find({ type: 'Text', text: /^removed foreign-fin · \d{2}:\d{2}$/ }))?.text).toBeDefined()

  // Clear finished routes remaining own finished agents (fin-two + sub-fin-2) through helpers: logs & scrubs
  await ui.press({ key: 'clear-finished' })
  await clock.settle()
  expect(ran.map(c => `${c[1]} ${c[2]}`)).toEqual(['rm t27a', 'rm t27x', 'rm t27b'])
  expect(await ui.find({ key: 'end-t27b' })).toBeUndefined()
  expect(await ui.find({ key: 'end-sub:sub27-2' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^removed fin-two · \d{2}:\d{2}$/ }))?.text).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^removed sub-fin-2 · \d{2}:\d{2}$/ }))?.text).toBeDefined()
  await ui.unmount()
})

test('28. working Claude/Gemini cards get Option C tint, border and stable sweep Svg on desktop; idle and blocked stay unchanged', async ($, on) => {
  const clock = mock.clock(on, { now: 1797346000000 })
  const workClaude = makeTerminal({
    address: 't28c',
    name: 'live-claude',
    app: 'claude',
    state: 'working',
    msg: 'Writing code',
    createdMs: 1797345999000,
  })
  const workGemini = makeTerminal({
    address: 't28g',
    name: 'live-gemini',
    argv: ['agy'],
    program: 'agy',
    app: 'antigravity',
    state: 'working',
    msg: 'Checking layout',
    createdMs: 1797345998000,
  })
  const idleClaude = makeTerminal({
    address: 't28i',
    name: 'idle-claude',
    app: 'claude',
    state: 'idle',
    msg: 'Waiting',
    createdMs: 1797345997000,
  })
  const blockedClaude = makeTerminal({
    address: 't28b',
    name: 'blocked-claude',
    app: 'claude',
    state: 'blocked',
    kind: 'permission',
    msg: 'Run command?',
    createdMs: 1797345996000,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [workClaude, workGemini, idleClaude, blockedClaude])],
    toolResultStdout: JSON.stringify([
      { address: 't28c', name: 'live-claude' },
      { address: 't28g', name: 'live-gemini' },
      { address: 't28i', name: 'idle-claude' },
      { address: 't28b', name: 'blocked-claude' },
    ]),
  })
  on('agent.spawn', async () => ({ model: 'claude-opus-5-5', agentId: 'sub28' }))

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg claude' })
  await $.agent.spawn({ subagentType: 'Explore', prompt: 'Inspect', description: 'sub-work' } as never)
  await clock.settle()

  const expectedSweepW = Math.round(PANE_PROPS.bodyColumns * 8.85) - 2
  type ChildNode = { type?: string; props?: Record<string, unknown> }
  const firstChild = (node: { children: readonly unknown[] } | undefined): ChildNode | undefined =>
    node?.children[0] && typeof node.children[0] === 'object' ? (node.children[0] as ChildNode) : undefined

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })

  // Working Claude (Herdr)
  const claudeCard = await ui.find({ key: 'card-t28c', type: 'Box' })
  expect(claudeCard?.props.backgroundColor).toBe('#D9775714')
  expect(claudeCard?.props.borderColor).toBe('#D9775759')
  expect(claudeCard?.props.padding).toBe(0)
  const claudeWrap = await ui.find({ key: 'sweep-wrap-t28c', type: 'Box' })
  expect(claudeWrap?.props.width).toBe('100%')
  expect(claudeWrap?.props.overflow).toBe('hidden')
  const claudeSweep = firstChild(claudeWrap)
  expect(claudeSweep?.type).toBe('Svg')
  expect(claudeSweep?.props?.width).toBe(expectedSweepW)
  expect(claudeSweep?.props?.height).toBe(10)
  const claudeSrc = String(claudeSweep?.props?.source)
  expect(claudeSrc).toContain('#D97757')
  expect(claudeSrc).toContain('prefers-reduced-motion')
  expect(claudeSrc).toContain('prefers-color-scheme: dark')
  expect(claudeSrc).toContain('<mask')

  // Working Claude subagent
  const subCard = await ui.find({ key: 'card-sub:sub28', type: 'Box' })
  expect(subCard?.props.backgroundColor).toBe('#D9775714')
  expect(subCard?.props.borderColor).toBe('#D9775759')
  const subWrap = await ui.find({ key: 'sweep-wrap-sub:sub28', type: 'Box' })
  const subSweep = firstChild(subWrap)
  expect(subSweep?.type).toBe('Svg')
  expect(subSweep?.props?.width).toBe(expectedSweepW)
  expect(subSweep?.props?.height).toBe(10)
  expect(String(subSweep?.props?.source)).toContain('#D97757')

  // Working Gemini
  const geminiCard = await ui.find({ key: 'card-t28g', type: 'Box' })
  expect(geminiCard?.props.backgroundColor).toBe('#3B82F614')
  expect(geminiCard?.props.borderColor).toBe('#3B82F659')
  expect(geminiCard?.props.padding).toBe(0)
  const geminiWrap = await ui.find({ key: 'sweep-wrap-t28g', type: 'Box' })
  const geminiSweep = firstChild(geminiWrap)
  expect(geminiSweep?.type).toBe('Svg')
  expect(geminiSweep?.props?.width).toBe(expectedSweepW)
  expect(geminiSweep?.props?.height).toBe(10)
  const geminiSrc = String(geminiSweep?.props?.source)
  expect(geminiSrc).toContain('#3B82F6')
  expect(geminiSrc).toContain('prefers-reduced-motion')
  expect(geminiSrc).toContain('prefers-color-scheme: dark')

  // Idle card: neutral border, no tint, no sweep
  const idleCard = await ui.find({ key: 'card-t28i', type: 'Box' })
  expect(idleCard?.props.backgroundColor).toBeUndefined()
  expect(idleCard?.props.borderColor).toBe('subtle')
  expect(await ui.find({ key: 'sweep-wrap-t28i' })).toBeUndefined()

  // Blocked card: keeps amber border, tint and hazard stripe, no sweep
  const blockedCard = await ui.find({ key: 'card-t28b', type: 'Box' })
  expect(blockedCard?.props.backgroundColor).toBe('#F59E0B14')
  expect(blockedCard?.props.borderColor).toBe('warning')
  const hazard = (blockedCard?.children ?? []).find((c): c is ChildNode => {
    if (!c || typeof c !== 'object') return false
    const n = c as ChildNode
    return n.type === 'Svg' && n.props?.height === 4
  })
  expect(hazard).toBeDefined()
  expect(String(hazard?.props?.source)).toContain('<pattern')
  expect(await ui.find({ key: 'sweep-wrap-t28b' })).toBeUndefined()

  // Exactly 3 sweep Svgs total (the 3 working cards; none for idle or blocked)
  const allSweeps = (await ui.findAll({ type: 'Svg' })).filter(s => s.props.height === 10)
  expect(allSweeps.length).toBe(3)

  // Stable Svg source across timer redraws so the CSS sheen does not restart
  await clock.advance(31_000)
  await clock.settle()
  expect(String(firstChild(await ui.find({ key: 'sweep-wrap-t28c', type: 'Box' }))?.props?.source)).toBe(claudeSrc)
  expect(String(firstChild(await ui.find({ key: 'sweep-wrap-t28g', type: 'Box' }))?.props?.source)).toBe(geminiSrc)
  await ui.unmount()

  // Terminal surface: keeps standard cards with no sweep Svg or desktop tint
  const term = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'terminal',
    props: PANE_PROPS,
  })
  expect(await term.find({ key: 'sweep-wrap-t28c' })).toBeUndefined()
  expect(await term.find({ key: 'sweep-wrap-t28g' })).toBeUndefined()
  expect((await term.find({ key: 'card-t28c', type: 'Box' }))?.props.backgroundColor).toBeUndefined()
  expect((await term.find({ key: 'card-t28g', type: 'Box' }))?.props.backgroundColor).toBeUndefined()
  await term.unmount()
})

test('29. installed agy whose usage command fails keeps the Antigravity dim error row', async ($, on) => {
  const clock = mock.clock(on, { now: 60_000 })
  stubHost(on, clock, {
    lines: SAMPLE_LINES.slice(0, 1),
    agyUsageStdout: JSON.stringify({ status: 'ERROR', error: 'auth expired' }),
    agyUsageExitCode: 1,
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      component: 'Pane',
      requestId: PANE_ID,
      surface,
      props: PANE_PROPS,
    })
    expect((await ui.find({ type: 'Text', text: /^Antigravity$/ }))?.text).toBe('Antigravity')
    expect((await ui.find({ type: 'Text', text: /auth expired/ }))?.text).toContain('auth expired')
    expect((await ui.findAll({ type: 'Text', text: /^—$/ })).length).toBe(4)
    await ui.unmount()
  }
})

test('30. /agents-hub registers on session.start, opens the sidebar pane, and returns its text', async ($, on) => {
  const clock = mock.clock(on, { now: 60_000 })
  const registered: Record<string, unknown>[] = []
  const opened: { id: string; title?: string }[] = []
  stubHost(on, clock, {
    lines: SAMPLE_LINES.slice(0, 1),
    onCommandRegister: spec => {
      registered.push(spec)
    },
    onUiOpen: pane => {
      opened.push(pane)
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  const reg = registered.find(c => c.name === 'agents-hub')
  expect(reg?.name).toBe('agents-hub')
  expect(reg?.immediate).toBe(true)

  const res = await $.command.run({
    command: 'agents-hub',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 140 },
  })
  expect(opened).toEqual([{ id: PANE_ID, title: 'Agents Hub' }])
  expect(res.text).toBe('Opened the Agents Hub sidebar.')
})

test('31. incomplete meta retries every 15s until complete, and caps retries at 8', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  let lateReads = 0
  let stuckReads = 0
  const lateAgent = makeTerminal({
    address: 't31a',
    name: 'late-footer',
    argv: ['agy', '--model', 'gemini-4-neon'],
    program: 'agy',
    app: 'antigravity',
    state: 'idle',
    msg: 'Waiting',
    createdMs: 9_500,
  })
  const stuckAgent = makeTerminal({
    address: 't31b',
    name: 'no-footer',
    argv: ['claude'],
    program: 'claude',
    app: 'claude',
    state: 'idle',
    msg: 'Waiting',
    createdMs: 9_400,
  })
  stubHost(on, clock, {
    lines: [snapLine(1, [lateAgent, stuckAgent])],
    metaByAddr: {
      t31a: () => {
        lateReads += 1
        return lateReads === 1 ? 'Starting TUI...\n' : AGY_NEON_SCREEN
      },
      t31b: () => {
        stuckReads += 1
        return 'Booting without footer...\n'
      },
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  // Initial read: lateAgent only has argv model; stuckAgent has no footer
  expect(lateReads).toBe(1)
  expect(stuckReads).toBe(1)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await ui.press({ key: 'scope-all' })
  expect((await ui.find({ type: 'Text', text: /^Gemini 4 Neon$/ }))?.text).toBe('Gemini 4 Neon')
  expect(await ui.find({ type: 'Text', text: /Gemini 4 Neon · medium · auto/ })).toBeUndefined()

  // First 15s retry: lateAgent gets its full footer and stops retrying; stuckAgent gets retry #1
  await clock.advance(15_000)
  await clock.settle()
  expect(lateReads).toBe(2)
  expect(stuckReads).toBe(2)
  expect((await ui.find({ type: 'Text', text: /Gemini 4 Neon · medium · auto/ }))?.text).toBe(
    'Gemini 4 Neon · medium · auto',
  )

  // Advance 7 more 15s intervals (105s): stuckAgent hits its 8th retry (9 total reads); lateAgent stays at 2
  for (let i = 0; i < 7; i += 1) {
    await clock.advance(15_000)
    await clock.settle()
  }
  expect(lateReads).toBe(2)
  expect(stuckReads).toBe(9) // 1 initial + 8 retries

  // Advance another 90s (6 more 15s ticks, still < 120s since stuckAgent's last read): stuckAgent must NOT retry again
  for (let i = 0; i < 6; i += 1) {
    await clock.advance(15_000)
    await clock.settle()
  }
  expect(stuckReads).toBe(9)
  await ui.unmount()
})

test('32. idle live agent refreshes meta every 2 minutes while finished agent is skipped', async ($, on) => {
  const clock = mock.clock(on, { now: 10_000 })
  let liveReads = 0
  let finishedReads = 0
  let modeLine = '  ⏵⏵ auto mode on (shift+tab to cycle)'
  const idleClaude = makeTerminal({
    address: 't32a',
    name: 'idle-claude',
    argv: ['claude'],
    program: 'claude',
    app: 'claude',
    state: 'idle',
    msg: 'Ready',
    createdMs: 9_000,
  })
  const finishedClaude = {
    ...makeTerminal({
      address: 't32f',
      name: 'done-claude',
      argv: ['claude'],
      program: 'claude',
      app: 'claude',
      state: 'done',
      createdMs: 8_000,
    }),
    state: 'finished',
    exit_code: 0,
    finished_ms: 9_500,
  }
  stubHost(on, clock, {
    lines: [snapLine(1, [idleClaude, finishedClaude])],
    metaByAddr: {
      t32a: () => {
        liveReads += 1
        return [
          ' ▐▛███▛█   Claude Code v2.1.347',
          '▝▜██████▀  Opus 5.5 with high effort · Claude Pro',
          '────────────────────────────────────────────────────────────────',
          modeLine,
        ].join('\n')
      },
      t32f: () => {
        finishedReads += 1
        return CLAUDE_OPUS_SCREEN
      },
    },
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(liveReads).toBe(1)
  expect(finishedReads).toBe(0)

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    component: 'Pane',
    requestId: PANE_ID,
    surface: 'desktop',
    props: PANE_PROPS,
  })
  await ui.press({ key: 'scope-all' })
  expect((await ui.find({ type: 'Text', text: /Opus 5\.5 · high · auto/ }))?.text).toBe('Opus 5.5 · high · auto')

  // Mode switches mid-session while agent stays idle (no status event)
  modeLine = '  ⏵⏵ plan mode on (shift+tab to cycle)'
  await clock.advance(60_000)
  await clock.settle()
  expect(liveReads).toBe(1) // not yet 2 minutes

  await clock.advance(60_000)
  await clock.settle()
  expect(liveReads).toBe(2)
  expect(finishedReads).toBe(0)
  expect((await ui.find({ type: 'Text', text: /Opus 5\.5 · high · plan/ }))?.text).toBe('Opus 5.5 · high · plan')
  await ui.unmount()
})
