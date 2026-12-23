import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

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
  msg?: string
  turn?: number
  createdMs?: number
}) {
  return {
    address: opts.address,
    name: opts.name,
    argv: opts.argv ?? ['claude'],
    cwd: '/tmp/work',
    created_ms: opts.createdMs ?? 1_000_000,
    finished_ms: null,
    exit_code: null,
    state: 'live',
    turn: opts.turn ?? 0,
    labels: {},
    parent: null,
    foreground: opts.program
      ? { name: opts.program, argv: opts.argv ?? [opts.program], cwd: '/tmp/work', pid: 100 }
      : null,
    status: opts.state
      ? {
          app: opts.app ?? 'claude',
          state: opts.state,
          ...(opts.msg ? { msg: opts.msg } : {}),
        }
      : null,
    status_ms: opts.createdMs ?? 1_000_000,
  }
}

function createEventStream(initialLines: readonly string[] = []) {
  const queue: string[] = [...initialLines]
  let notify: (() => void) | null = null
  let closed = false

  return {
    push(...lines: string[]) {
      queue.push(...lines)
      const fn = notify
      notify = null
      fn?.()
    },
    close() {
      closed = true
      const fn = notify
      notify = null
      fn?.()
    },
    async *generator() {
      while (!closed) {
        if (queue.length > 0) {
          const batch = queue.splice(0, queue.length)
          yield { stream: 'stdout' as const, text: `${batch.join('\n')}\n` }
        } else {
          await new Promise<void>(resolve => {
            notify = resolve
          })
        }
      }
      return { value: { code: 0, signal: null } }
    },
  }
}

function stubWakeHost(
  on: On,
  opts: {
    stream: ReturnType<typeof createEventStream>
    initialSessionStatus?: 'idle' | 'busy' | 'waiting'
    toolResultStdout?: string | ((command: string) => string)
  },
) {
  let sessionStatus: 'idle' | 'busy' | 'waiting' = opts.initialSessionStatus ?? 'idle'
  const wakes: string[] = []
  const notes: string[] = []

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ID: 'sess-wake-1' } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__agents-hub__${e.name}` } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('session.info', () => ({ value: { transcriptPath: '', state: { status: sessionStatus } } }))
  on('session.state', (_, e) => {
    sessionStatus = e.status
    return { status: e.status }
  })
  on('session.append', (_, e, next) => {
    const content = (e.message as { content?: { type?: string; text?: string }[] })?.content
    if (Array.isArray(content)) {
      for (const block of content) {
        if (block.type === 'text' && typeof block.text === 'string') notes.push(block.text)
      }
    }
    return next(e)
  })
  on('prompt.submit', (_, e) => {
    wakes.push(e.text)
    return { text: e.text }
  })
  on('tool.call', { tool: 'Bash' }, (_, e) => {
    const out =
      typeof opts.toolResultStdout === 'function' ? opts.toolResultStdout(e.command) : opts.toolResultStdout
    return { result: out ? { stdout: out } : {} }
  })
  on('process.run', async (_, e) => {
    if (e.argv.join(' ').includes('command -v hc')) {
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
    return yield* opts.stream.generator()
  })

  return {
    wakes,
    notes,
    setSessionStatus(status: 'idle' | 'busy' | 'waiting') {
      sessionStatus = status
    },
  }
}

test('1. spawn (hc run) -> first turn finishes while idle -> appends note and wakes once', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: JSON.stringify({ address: 't35', name: 'today-audit', state: 'live', turn: 0 }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(
      2,
      't35',
      'created',
      makeTerminal({
        address: 't35',
        name: 'today-audit',
        app: 'claude',
        state: 'working',
        msg: 'Auditing header',
        turn: 0,
        createdMs: 1_000_000,
      }),
    ),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name today-audit claude' })
  await clock.settle()

  expect(host.wakes).toEqual([])
  expect(host.notes).toEqual([])

  await clock.advance(5_000)
  stream.push(
    eventLine(3, 't35', 'status', {
      status: { app: 'claude', state: 'done', msg: 'Audit complete' },
      status_ms: 1_005_000,
      turn: 0,
    }),
  )
  await clock.settle()

  expect(host.notes.length).toBe(1)
  expect(host.notes[0]).toContain('today-audit')
  expect(host.notes[0]).toContain('t35')
  expect(host.notes[0]).toContain('finished its turn')
  expect(host.wakes.length).toBe(1)
  expect(host.wakes[0]).toContain('today-audit')
  expect(host.wakes[0]).toContain('finished its turn')

  stream.close()
})

test('2. hc send -> previous-turn done then working (turn 1) -> finishes -> wakes once more', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: cmd =>
      cmd.includes('hc run')
        ? JSON.stringify({ address: 't35', name: 'kinora-docs-plan', state: 'live', turn: 0 })
        : JSON.stringify({
            address: 't35',
            name: 'kinora-docs-plan',
            turn: 0,
            status: { app: 'antigravity', state: 'done', msg: 'Turn 0 done' },
          }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  // Turn 0: spawn and finish
  stream.push(
    eventLine(
      2,
      't35',
      'created',
      makeTerminal({
        address: 't35',
        name: 'kinora-docs-plan',
        argv: ['agy'],
        program: 'agy',
        app: 'antigravity',
        state: 'working',
        msg: 'Planning docs',
        turn: 0,
        createdMs: 1_000_000,
      }),
    ),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name kinora-docs-plan agy -i "plan"' })
  await clock.settle()

  await clock.advance(5_000)
  stream.push(
    eventLine(3, 't35', 'status', {
      status: { app: 'antigravity', state: 'done', msg: 'Turn 0 done' },
      status_ms: 1_005_000,
      turn: 0,
    }),
  )
  await clock.settle()
  expect(host.wakes.length).toBe(1)
  expect(host.notes.length).toBe(1)

  // Woken turn: session sends a follow-up via `hc send`, which reports the previous turn's "done" right before working.
  await $.session.state({ status: 'busy' })
  await $.tool.call({ tool: 'Bash', command: 'hc send t35 "implement step 2"' })
  stream.push(
    eventLine(4, 't35', 'status', {
      status: { app: 'antigravity', state: 'done', msg: 'Turn 0 done' },
      status_ms: 1_006_000,
      turn: 0,
    }),
    eventLine(5, 't35', 'status', {
      status: { app: 'antigravity', state: 'working', msg: 'Implementing step 2' },
      status_ms: 1_007_000,
      turn: 1,
    }),
  )
  await clock.settle()
  await $.session.state({ status: 'idle' })
  await clock.settle()

  // No duplicate wake from the previous turn's "done" status.
  expect(host.wakes.length).toBe(1)
  expect(host.notes.length).toBe(1)

  // Turn 1 finishes while the session is idle -> one more wake.
  await clock.advance(120_000)
  stream.push(
    eventLine(6, 't35', 'status', {
      status: { app: 'antigravity', state: 'done', msg: 'Step 2 complete' },
      status_ms: 1_127_000,
      turn: 1,
    }),
  )
  await clock.settle()

  expect(host.notes.length).toBe(2)
  expect(host.notes[1]).toContain('kinora-docs-plan')
  expect(host.notes[1]).toContain('Step 2 complete')
  expect(host.wakes.length).toBe(2)
  expect(host.wakes[1]).toContain('kinora-docs-plan')

  stream.close()
})

test('3a. two different agents finish in a row with no user message between -> each wakes once, no duplicate wake for one turn', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: cmd =>
      JSON.stringify(
        cmd.includes('worker-a')
          ? { address: 't40', name: 'worker-a', state: 'live', turn: 0 }
          : { address: 't41', name: 'worker-b', state: 'live', turn: 0 },
      ),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(
      2,
      't40',
      'created',
      makeTerminal({ address: 't40', name: 'worker-a', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_000 }),
    ),
    eventLine(
      3,
      't41',
      'created',
      makeTerminal({ address: 't41', name: 'worker-b', app: 'antigravity', argv: ['agy'], program: 'agy', state: 'working', turn: 0, createdMs: 1_000_100 }),
    ),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name worker-a claude' })
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name worker-b agy' })
  await clock.settle()

  // First agent finishes -> wake #1
  await clock.advance(5_000)
  stream.push(
    eventLine(4, 't40', 'status', {
      status: { app: 'claude', state: 'done', msg: 'A done' },
      status_ms: 1_005_000,
      turn: 0,
    }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(1)
  expect(host.wakes.length).toBe(1)
  expect(host.wakes[0]).toContain('worker-a')

  // Second agent finishes 10s later, no user message between -> queued until WAKE_GAP_MS (20s after wake #1) -> wake #2
  await clock.advance(10_000)
  stream.push(
    eventLine(5, 't41', 'status', {
      status: { app: 'antigravity', state: 'done', msg: 'B done' },
      status_ms: 1_015_000,
      turn: 0,
    }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(2)
  expect(host.wakes.length).toBe(1)

  await clock.advance(9_000)
  await clock.settle()
  expect(host.wakes.length).toBe(1) // 19s since wake #1: still inside the gap

  await clock.advance(1_000)
  await clock.settle()
  expect(host.wakes.length).toBe(2)
  expect(host.wakes[1]).toContain('worker-b')

  // Duplicate "done" status event for the same turn -> no 3rd wake
  await clock.advance(5_000)
  stream.push(
    eventLine(6, 't41', 'status', {
      status: { app: 'antigravity', state: 'done', msg: 'B done' },
      status_ms: 1_020_000,
      turn: 0,
    }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(2)
  expect(host.wakes.length).toBe(2)

  stream.close()
})

test('3b. same agent finishes two turns in a row with no user message between -> wakes once per finished turn', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: JSON.stringify({ address: 't42', name: 'repeat-worker', state: 'live', turn: 0 }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(
      2,
      't42',
      'created',
      makeTerminal({ address: 't42', name: 'repeat-worker', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_000 }),
    ),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name repeat-worker claude' })
  await clock.settle()

  // Turn 0 finishes -> wake #1
  await clock.advance(5_000)
  stream.push(
    eventLine(3, 't42', 'status', {
      status: { app: 'claude', state: 'done', msg: 'First turn done' },
      status_ms: 1_005_000,
      turn: 0,
    }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(1)
  expect(host.wakes.length).toBe(1)

  // Turn 1 starts via hc send and finishes 15s later (no user message between) -> wake #2
  await $.tool.call({ tool: 'Bash', command: 'hc send t42 "second pass"' })
  stream.push(
    eventLine(4, 't42', 'status', {
      status: { app: 'claude', state: 'working', msg: 'Second pass' },
      status_ms: 1_006_000,
      turn: 1,
    }),
  )
  await clock.settle()

  await clock.advance(15_000)
  stream.push(
    eventLine(5, 't42', 'status', {
      status: { app: 'claude', state: 'done', msg: 'Second turn done' },
      status_ms: 1_021_000,
      turn: 1,
    }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(2)
  expect(host.wakes.length).toBe(1)

  await clock.advance(45_000)
  await clock.settle()
  expect(host.wakes.length).toBe(2)

  // Redundant "done" for turn 1 -> no duplicate wake
  await clock.advance(5_000)
  stream.push(
    eventLine(6, 't42', 'status', {
      status: { app: 'claude', state: 'done', msg: 'Second turn done' },
      status_ms: 1_026_000,
      turn: 1,
    }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(2)
  expect(host.wakes.length).toBe(2)

  stream.close()
})

test('4. session busy when agent finishes -> no wake while busy; wakes once session goes idle', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    initialSessionStatus: 'busy',
    toolResultStdout: JSON.stringify({ address: 't43', name: 'busy-worker', state: 'live', turn: 0 }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(
      2,
      't43',
      'created',
      makeTerminal({ address: 't43', name: 'busy-worker', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_000 }),
    ),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name busy-worker claude' })
  await clock.settle()

  // Agent finishes while session is busy -> note appended, but no wake yet
  await clock.advance(5_000)
  stream.push(
    eventLine(3, 't43', 'status', {
      status: { app: 'claude', state: 'done', msg: 'Finished while busy' },
      status_ms: 1_005_000,
      turn: 0,
    }),
  )
  await clock.settle()

  expect(host.notes.length).toBe(1)
  expect(host.notes[0]).toContain('busy-worker')
  expect(host.wakes).toEqual([])

  // Session transitions to idle -> deferred wake now fires once
  await $.session.state({ status: 'idle' })
  await clock.settle()

  expect(host.wakes.length).toBe(1)
  expect(host.wakes[0]).toContain('busy-worker')
  expect(host.wakes[0]).toContain('finished its turn')

  stream.close()
})

test('5. two finishes while busy -> one wake naming both when session goes idle', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    initialSessionStatus: 'busy',
    toolResultStdout: cmd =>
      JSON.stringify(
        cmd.includes('alpha')
          ? { address: 't50', name: 'alpha', state: 'live', turn: 0 }
          : { address: 't51', name: 'beta', state: 'live', turn: 0 },
      ),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(2, 't50', 'created', makeTerminal({ address: 't50', name: 'alpha', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_000 })),
    eventLine(3, 't51', 'created', makeTerminal({ address: 't51', name: 'beta', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_100 })),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name alpha claude' })
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name beta claude' })
  await clock.settle()

  await clock.advance(5_000)
  stream.push(
    eventLine(4, 't50', 'status', { status: { app: 'claude', state: 'done', msg: 'Alpha done' }, status_ms: 1_005_000, turn: 0 }),
    eventLine(5, 't51', 'status', { status: { app: 'claude', state: 'done', msg: 'Beta done' }, status_ms: 1_005_100, turn: 0 }),
  )
  await clock.settle()
  expect(host.notes.length).toBe(2)
  expect(host.wakes).toEqual([])

  await $.session.state({ status: 'idle' })
  await clock.settle()

  expect(host.wakes.length).toBe(1)
  expect(host.wakes[0]).toBe('Sub-agents "alpha", "beta" finished their turns. Check their results and continue.')

  stream.close()
})

test('6. loop guard pauses at 5 consecutive wakes with visible note & band, then resets on composer prompt', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: JSON.stringify({ address: 't60', name: 'loop-worker', state: 'live', turn: 0 }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(2, 't60', 'created', makeTerminal({ address: 't60', name: 'loop-worker', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_000 })),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name loop-worker claude' })
  await clock.settle()

  let seq = 3
  for (let turn = 0; turn < 5; turn += 1) {
    if (turn > 0) {
      stream.push(eventLine(seq++, 't60', 'status', { status: { app: 'claude', state: 'working', msg: `Turn ${turn}` }, status_ms: 1_000_000 + turn * 60_000, turn }))
      await clock.settle()
      await clock.advance(60_000)
    }
    stream.push(eventLine(seq++, 't60', 'status', { status: { app: 'claude', state: 'done', msg: `Done ${turn}` }, status_ms: 1_005_000 + turn * 60_000, turn }))
    await clock.settle()
  }
  expect(host.wakes.length).toBe(5)

  // 6th finish in a row -> suppressed by loop guard, note says so, band shows paused
  stream.push(eventLine(seq++, 't60', 'status', { status: { app: 'claude', state: 'working', msg: 'Turn 5' }, status_ms: 1_400_000, turn: 5 }))
  await clock.settle()
  stream.push(eventLine(seq++, 't60', 'status', { status: { app: 'claude', state: 'done', msg: 'Done 5' }, status_ms: 1_405_000, turn: 5 }))
  await clock.settle()

  expect(host.wakes.length).toBe(5)
  expect(host.notes[5]).toContain('Auto-wake paused after 5 automatic turns in a row; it resumes when you send a message.')

  const band = await $.ui.mount({
    plugin: 'agents-hub',
    component: 'AbovePrompt',
    surface: 'desktop',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 8,
      bodyColumns: 80,
      scroll: { offset: 0, bodyRows: 8 },
      view: {},
    },
  })
  expect((await band.find({ type: 'Text', text: /auto-wake paused/ }))?.text).toBe('auto-wake paused')
  await band.unmount()

  // User sends a composer prompt -> resets guard -> next finish wakes again
  await $.prompt.submit({ text: 'keep going', origin: { kind: 'composer' }, wait: true })
  await clock.settle()
  const wakesBefore = host.wakes.length

  stream.push(eventLine(seq++, 't60', 'status', { status: { app: 'claude', state: 'working', msg: 'Turn 6' }, status_ms: 1_500_000, turn: 6 }))
  await clock.settle()
  await clock.advance(65_000)
  stream.push(eventLine(seq++, 't60', 'status', { status: { app: 'claude', state: 'done', msg: 'Done 6' }, status_ms: 1_565_000, turn: 6 }))
  await clock.settle()

  expect(host.wakes.length).toBe(wakesBefore + 1)

  stream.close()
})

test('7. no wake after Auto-wake is switched Off', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: JSON.stringify({ address: 't70', name: 'off-worker', state: 'live', turn: 0 }),
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  stream.push(
    eventLine(2, 't70', 'created', makeTerminal({ address: 't70', name: 'off-worker', app: 'claude', state: 'working', turn: 0, createdMs: 1_000_000 })),
  )
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name off-worker claude' })
  await clock.settle()

  const pane = await $.ui.mount({
    plugin: 'agents-hub',
    component: 'Pane',
    requestId: 'agents-hub',
    surface: 'desktop',
    props: {
      title: 'Agents Hub',
      isFocused: false,
      bodyColumns: 40,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  })
  const toggle = await pane.find({ key: 'autowake', type: 'Button' })
  expect(toggle?.props.label).toBe('On')
  await pane.press({ key: 'autowake' })
  await clock.settle()
  await pane.unmount()

  await clock.advance(5_000)
  stream.push(
    eventLine(3, 't70', 'status', { status: { app: 'claude', state: 'done', msg: 'Finished while off' }, status_ms: 1_005_000, turn: 0 }),
  )
  await clock.settle()

  expect(host.notes.length).toBe(1)
  expect(host.wakes).toEqual([])

  stream.close()
})

/** Spawns one agent as this session's, then ends it with `exit` (after `doneFirst`, with one finished turn). */
async function runToExit(
  $: Parameters<Parameters<typeof test>[1]>[0],
  on: On,
  opts: { exit: Record<string, unknown>; argv?: string[]; doneFirst?: boolean; command?: string; isBusy?: boolean },
) {
  const clock = mock.clock(on, { now: 1_000_000 })
  const stream = createEventStream([snapLine(1, [])])
  const host = stubWakeHost(on, {
    stream,
    toolResultStdout: JSON.stringify({ address: 't44', name: 'later-line', state: 'live', turn: 0 }),
  })
  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const argv = opts.argv ?? ['agy']
  stream.push(eventLine(2, 't44', 'created', makeTerminal({ address: 't44', name: 'later-line', argv })))
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name later-line agy "x"' })
  await clock.settle()
  if (opts.doneFirst) {
    stream.push(eventLine(3, 't44', 'status', { status: { app: 'agy', state: 'done' }, status_ms: 1_001_000, turn: 0 }))
    await clock.settle()
    await clock.advance(30_000)
    await clock.settle()
  }
  if (opts.command) await $.tool.call({ tool: 'Bash', command: opts.command })
  stream.push(eventLine(4, 't44', 'finished', { finished_ms: 1_040_000, exit_code: null, signal: null, reason: 'exited', ...opts.exit }))
  await clock.settle()
  await clock.advance(60_000)
  await clock.settle()
  stream.close()
  return host
}

test('8. agent fails at launch (exit 2) while idle -> wakes once, and the note is in the mod\'s own words', async ($, on) => {
  const host = await runToExit($, on, { exit: { exit_code: 2 } })
  expect(host.wakes).toEqual([
    'Sub-agent "later-line" exited with code 2 before finishing its first turn. Read its output to see why and continue.',
  ])
  expect(host.notes.length).toBe(1)
  expect(host.notes[0]).toContain('exited with code 2 before finishing its first turn.')
  expect(host.notes[0]).not.toContain('written by the agent')
})

test('9. agent finishes a turn, then crashes -> wakes for both', async ($, on) => {
  const host = await runToExit($, on, { exit: { signal: 11 }, doneFirst: true })
  expect(host.wakes.length).toBe(2)
  expect(host.wakes[1]).toContain('"later-line" was stopped by signal 11.')
})

test('10. agent ended on purpose, by this session or anyone through Herdr -> no wake', async ($, on) => {
  const host = await runToExit($, on, { exit: { signal: 1, reason: 'killed' } })
  expect(host.wakes).toEqual([])
  expect(host.notes[0]).toContain('was ended.')
})

test('11. this session runs hc kill -> no wake and no note, even on a bad exit code', async ($, on) => {
  const host = await runToExit($, on, { exit: { exit_code: 2 }, command: 'hc kill later-line' })
  expect(host.wakes).toEqual([])
  expect(host.notes).toEqual([])
})

test('12. a clean exit is no failure: a finished agent, or a plain command that has no turns', async ($, on) => {
  const host = await runToExit($, on, { exit: { exit_code: 0 }, argv: ['cargo', 'build'] })
  expect(host.wakes).toEqual([])
  expect(host.notes[0]).toContain(') exited.')
})
