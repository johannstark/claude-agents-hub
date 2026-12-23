import { expect, test } from 'claude-code/testing'
import { progressOf } from './band'
import { describeExit, groupOf, isFailedExit, petStateOf, toAgent, transitionOf } from './herdr'

const ended = (over: Record<string, unknown>) =>
  toAgent({ address: 't1', name: 'a', argv: ['agy'], state: 'finished', turn: 0, reason: 'exited', exit_code: null, signal: null, ...over })!
const done = { app: 'agy', state: 'done' }

test('which exits count as failed', () => {
  expect(isFailedExit(ended({ exit_code: 2 }))).toBe(true)
  expect(isFailedExit(ended({ signal: 11, status: done }))).toBe(true)
  expect(isFailedExit(ended({ exit_code: 0 }))).toBe(true) // quit before its first turn
  expect(isFailedExit(ended({ exit_code: 0, status: done }))).toBe(false)
  expect(isFailedExit(ended({ exit_code: 0, turn: 3 }))).toBe(false)
  expect(isFailedExit(ended({ exit_code: 0, argv: ['make'] }))).toBe(false)
  expect(isFailedExit(ended({ exit_code: 1, argv: ['make'] }))).toBe(true)
  expect(isFailedExit(ended({ signal: 1, reason: 'killed' }))).toBe(false)
})

test('a failed exit asks for you and never counts as done', () => {
  const failed = ended({ exit_code: 2 })
  expect(groupOf(failed)).toBe('needs-you')
  expect(petStateOf(failed, true)).toBe('error')
  expect(groupOf(ended({ exit_code: 0, status: done }))).toBe('finished')
  const band = progressOf([failed, ended({ address: 't2', exit_code: 0, status: done })].map(a => ({
    id: a.address, name: 'a', kind: a.kind, state: petStateOf(a, false),
  })))
  expect(band).toMatchObject({ done: 1, total: 2, tone: 'error' })
})

test('the exit is told in the mod\'s own words', () => {
  expect(describeExit(ended({ exit_code: 2, turn: 4 }))).toBe('exited with code 2')
  expect(transitionOf(undefined, ended({ exit_code: 2, status: { app: 'agy', state: 'working', msg: 'agent text' } }))).toMatchObject({
    to: 'finished', isFailed: true, msg: 'exited with code 2 before finishing its first turn',
  })
})
