import { expect, mock, test } from 'claude-code/testing'
import { endedTargets, mentionsHcRun, stripHeredocs } from './herdr'

const RUN = 'hc run --bg --name x agy -i "go"'

test('hc run after a heredoc counts, whatever quotes the body holds', () => {
  const openers = ['<<EOF', "<<'EOF'", '<<"EOF"', '<<\\EOF', '<< EOF', "<< 'EOF'"]
  const bodies = ['hello', "do not, don't", 'a 5" pipe', 'open ( and ` and $(', '# note', '']
  for (const opener of openers) {
    for (const body of bodies) {
      expect(mentionsHcRun(`cat > f ${opener}\n${body}\nEOF\n${RUN}`)).toBe(true)
    }
  }
  expect(mentionsHcRun(`cat <<'EOF' > f && ${RUN}\ndon't\nEOF`)).toBe(true)
})

test('<<- closes on a tab-indented delimiter; << does not', () => {
  expect(mentionsHcRun(`cat <<-EOF\n\tdon't\n\tEOF\n${RUN}`)).toBe(true)
  expect(mentionsHcRun(`cat <<-'EOF'\n\tdon't\n\tEOF\n${RUN}`)).toBe(true)
  expect(mentionsHcRun(`cat <<EOF\n\tEOF\n${RUN}\nEOF`)).toBe(false)
})

test('several heredocs, on one line or one after another', () => {
  expect(mentionsHcRun(`cat <<A - <<'B'\ndon't\nB\nA\nplain\nB\n${RUN}`)).toBe(true)
  expect(mentionsHcRun(`cat <<A - <<'B'\ndon't\nA\n${RUN}\nB`)).toBe(false)
  expect(mentionsHcRun(`cat > a <<'EOF'\ndon't\nEOF\ncat > b <<'EOF'\nplain\nEOF\n${RUN}`)).toBe(true)
})

test('hc run only inside a heredoc body is not a launch', () => {
  expect(mentionsHcRun(`cat > f <<'EOF'\n${RUN}\nEOF`)).toBe(false)
  expect(mentionsHcRun(`cat > f <<EOF\n${RUN}\nEOF\necho ok`)).toBe(false)
  expect(mentionsHcRun(`cat > f <<EOF\nEOF \n${RUN}`)).toBe(false) // never closed
})

test('heredocs inside $(...) and double quotes', () => {
  expect(mentionsHcRun(`git log "$(cat <<'EOF'\ndon't (\nEOF\n)" && ${RUN}`)).toBe(true)
  expect(mentionsHcRun(`git log "$(cat <<'EOF'\n${RUN}\nEOF\n)"`)).toBe(false)
  expect(mentionsHcRun(`echo "$(cat <<'EOF'\ndon't\nEOF\n${RUN})"`)).toBe(true)
})

test('a << that opens no heredoc swallows nothing', () => {
  for (const line of [
    'cat <<< EOF',
    "cat <<<'EOF'",
    'cat <<<"it\'s"',
    'x=$((1 << 2))',
    '((x = 1 << y))',
    'echo "a << EOF"',
    "echo 'a <<EOF'",
    "ls # don't <<EOF",
  ]) {
    expect(stripHeredocs(`${line}\n${RUN}`)).toBe(`${line}\n${RUN}`)
    expect(mentionsHcRun(`${line}\n${RUN}`)).toBe(true)
  }
})

test('hc kill / hc rm count outside heredoc bodies only', () => {
  expect(endedTargets("cat > f <<'EOF'\nhc kill t1\nhc rm t1\nEOF")).toEqual([])
  expect(endedTargets("cat > f <<'EOF'\nfor n in a b; do hc rm $n; done\nEOF\nhc rm t2")).toEqual(['t2'])
  expect(endedTargets("cat > f <<'EOF'\ndon't\nEOF\nhc kill t1 && hc rm \"t1\"")).toEqual(['t1', 't1'])
  expect(endedTargets('for n in a b; do hc rm $n; done')).toEqual(['a', 'b'])
})

test('an agent launched after a heredoc with an apostrophe is adopted', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const notes: string[] = []
  const line = (seq: number, type: string, data: unknown) =>
    `${JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { seq, terminal: 't50', type, data } })}\n`
  let push: (text: string) => void = () => undefined
  const ok = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ID: 'sess-heredoc' } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__agents-hub__${e.name}` } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('session.info', () => ({ value: { transcriptPath: '', state: { status: 'busy' } } }))
  on('session.append', (_, e, next) => {
    notes.push(JSON.stringify(e.message))
    return next(e)
  })
  on('tool.call', { tool: 'Bash' }, () => ({
    result: { stdout: JSON.stringify({ address: 't50', name: 'x', state: 'live', turn: 0 }) },
  }))
  on('process.run', (_, e) => ({
    value: { ...ok, stdout: e.argv.join(' ').includes('command -v hc') ? '/x/hc\n/x/herdr-app\n' : '' },
  }))
  on('process.spawn', async function* () {
    yield { stream: 'stdout' as const, text: `${JSON.stringify({ seq: 1, terminals: [] })}\n` }
    for (;;) {
      const text = await new Promise<string>(resolve => {
        push = resolve
      })
      if (!text) return { value: { code: 0, signal: null } }
      yield { stream: 'stdout' as const, text }
    }
  })

  await $.session.start({ cwd: '/tmp/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  push(
    line(2, 'created', {
      address: 't50',
      name: 'x',
      argv: ['agy'],
      cwd: '/tmp/work',
      created_ms: 1_000_000,
      finished_ms: null,
      exit_code: null,
      state: 'live',
      turn: 0,
      labels: {},
      parent: null,
      foreground: null,
      status: { app: 'antigravity', state: 'working' },
      status_ms: 1_000_000,
    }),
  )
  await $.tool.call({ tool: 'Bash', command: `cat > f <<'EOF'\ndo not, don't\nEOF\n${RUN}` })
  await clock.settle()
  await clock.advance(5_000)
  push(line(3, 'status', { status: { app: 'antigravity', state: 'done' }, status_ms: 1_005_000, turn: 0 }))
  await clock.settle()

  expect(notes.length).toBe(1)
  expect(notes[0]).toContain('t50')
  push('')
})
