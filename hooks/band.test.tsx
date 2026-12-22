import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { bandSvg, barCells, progressOf, type Sector } from './band'
import type { PetState } from './types'

const team = (...states: PetState[]): Sector[] =>
  states.map((state, i) => ({ id: `t${i}`, name: `agent-${i}`, kind: 'claude', state }))

test('progress counts agents done and puts what needs the person first', () => {
  expect(progressOf([])).toBeNull()
  expect(progressOf(team('working', 'done', 'idle', 'working'))).toMatchObject({
    done: 2, total: 4, tone: 'working', label: '2 of 4 done', isMoving: true,
  })
  expect(progressOf(team('done', 'finished'))).toMatchObject({
    done: 2, total: 2, tone: 'done', label: '2 of 2 done', isMoving: false,
  })
  const blocked = progressOf(team('error', 'working', 'needs-you'))
  expect(blocked).toMatchObject({ tone: 'needs-you', label: 'agent-2 needs you' })
  expect(blocked?.lead.id).toBe('t2')
  expect(progressOf(team('needs-you', 'needs-you'))?.label).toBe('2 need you')
  const failed = progressOf(team('working', 'error'))
  expect(failed).toMatchObject({ done: 0, tone: 'error', label: 'agent-1 hit an error' })
  expect(failed?.lead.id).toBe('t1')
})

test('pixels animate only while an agent works, respect reduced motion, and stay put across redraws', () => {
  const working = progressOf(team('working', 'done'))!
  expect(bandSvg(working, 500)).toContain('@keyframes px')
  expect(bandSvg(working, 500)).toContain('prefers-reduced-motion')
  expect(bandSvg(working, 500)).toBe(bandSvg(working, 500))
  expect(bandSvg(progressOf(team('done', 'done'))!, 500)).not.toContain('@keyframes')
})

test('the pill stays inside the bar at both ends and escapes names', () => {
  for (const states of [['working'], ['done'], ['working', 'done']] as PetState[][]) {
    for (const width of [140, 420, 900]) {
      const svg = bandSvg(progressOf(team(...states))!, width)
      const pill = /<\/g><\/g><rect x="([\d.-]+)" width="(\d+)"/.exec(svg)
      expect(Number(pill?.[1])).toBeGreaterThanOrEqual(0)
      expect(Number(pill?.[1]) + Number(pill?.[2])).toBeLessThanOrEqual(width)
    }
  }
  const odd = progressOf([{ id: 't1', name: 'a<b>&"c', kind: 'claude', state: 'needs-you' }])!
  expect(bandSvg(odd, 400)).toContain('a&lt;b&gt;&amp;&quot;c needs you')
})

test('the terminal bar is always as wide as asked', () => {
  const p = progressOf(team('done', 'working', 'working'))!
  expect(barCells(p, 24)).toEqual({ filled: '▰'.repeat(8), rest: '▱'.repeat(16) })
})

function host(on: On, terminals: unknown[], opened: string[] = []) {
  const clock = mock.clock(on, { now: 1_000_000 })
  const ok = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ID: 'sess-band' } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__agents-hub__${e.name}` } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('session.info', () => ({ value: { transcriptPath: '', state: { status: 'busy' } } }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: JSON.stringify({ address: 't1', name: 'ours' }) } }))
  on('process.run', (_, e) => ({
    value: { ...ok, stdout: e.argv.join(' ').includes('command -v hc') ? '/x/hc\n/x/herdr-app\n' : '' },
  }))
  on('process.spawn', async function* () {
    yield { stream: 'stdout' as const, text: `${JSON.stringify({ seq: 1, terminals })}\n` }
    await clock.sleep(3_600_000)
    return { value: { code: 0, signal: null } }
  })
  return clock
}

test('This session is the default, All adds other chats, a blocked agent elsewhere still shows, and the band opens the sidebar', async ($, on) => {
  const terminal = (address: string, name: string, state: string) => ({
    address, name, argv: ['claude'], cwd: '/tmp/work', created_ms: 1_000_000, finished_ms: null, exit_code: null,
    state: 'live', turn: 0, labels: {}, parent: null, foreground: null,
    status: { app: 'claude', state, ...(state === 'blocked' ? { kind: 'permission' } : {}) }, status_ms: 1_000_000,
  })
  const opened: string[] = []
  const clock = host(on, [terminal('t1', 'ours', 'working'), terminal('t2', 'theirs', 'blocked')], opened)
  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'hc run --bg --name ours claude' })
  await clock.settle()

  for (const surface of ['desktop', 'terminal'] as const) {
    const pane = await $.ui.mount({
      plugin: 'agents-hub', component: 'Pane', requestId: 'agents-hub', surface,
      props: {
        title: 'Agents Hub', isFocused: true, bodyColumns: 44, placement: 'dock',
        scroll: { offset: 0, bodyRows: 40 }, view: {},
      } as never,
    })
    expect((await pane.find({ key: 'scope-session', type: 'Button' }))?.props).toMatchObject({
      label: 'This session 1', variant: 'primary',
    })
    expect((await pane.find({ key: 'scope-all', type: 'Button' }))?.props.label).toBe('All 2')
    expect(await pane.find({ type: 'Text', text: /^ours$/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^theirs$/ })).toBeUndefined()
    expect(await pane.find({ type: 'Text', text: /1 in other chats needs you/ })).toBeDefined()

    await pane.press({ key: 'scope-all' })
    expect(await pane.find({ type: 'Text', text: /^theirs$/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /in other chats/ })).toBeUndefined()
    expect((await pane.findAll({ type: 'Text', text: /^other chat$/ })).length).toBe(1)
    await pane.press({ key: 'scope-session' })
    await pane.unmount()

    const band = await $.ui.mount({
      plugin: 'agents-hub', component: 'AbovePrompt', surface,
      props: {
        hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 8, bodyColumns: 80,
        scroll: { offset: 0, bodyRows: 8 }, view: {},
      } as never,
    })
    opened.length = 0
    await band.press({ key: 'open-sidebar' })
    expect(opened).toEqual(['agents-hub'])
    await band.unmount()
  }
})
