import { expect, test } from 'claude-code/testing'

import { hands, task, world } from './world'

test('a task closes only with proof, in one line', async ($, on) => {
  world(on)
  const { start, say, tool, list } = hands($)
  await start()
  await say('Fix the header')
  await say('Update the docs')

  expect((await tool('close', { id: 'D-1', proof: '' })).isError).toBe(true)
  expect((await tool('drop', { id: 'D-1', reason: ' ' })).isError).toBe(true)
  expect((await tool('close', { id: 'D-9', proof: 'x' })).isError).toBe(true)
  expect((await tool('close', { id: 'd-1', proof: 'header.tsx:12' })).text).toBe('D-1 closed. 1 still open: D-2.')
  expect((await tool('close', { id: 'D-1', proof: 'again' })).text).toBe('D-1 was already closed. 1 still open: D-2.')
  expect((await tool('drop', { id: 'D-2', reason: 'withdrawn' })).text).toBe('D-2 dropped. Nothing else open.')
  expect(await list()).toBe('Nothing open.')
})

test('one message with several asks is split in one call', async ($, on) => {
  const w = world(on)
  const { start, say, tool, list } = hands($)
  await start()
  await say('Fix the header, then the footer')
  const split = await tool('add', { texts: ['Fix the header', 'Fix the footer'], from: 'D-1' })

  expect(split.text).toBe('Logged D-2, D-3 in place of D-1. 2 still open: D-2, D-3.')
  expect(w.saved()[0].status).toBe('dropped')
  expect(await list()).toBe('2 open:\n- D-2: Fix the header\n- D-3: Fix the footer')
  expect((await tool('add', { texts: [] })).isError).toBe(true)
  expect((await tool('add', { text: 'The older spelling' })).text).toContain('Logged D-4.')
})

test("another project's tasks never reach this session", async ($, on) => {
  const w = world(on, {
    project: '/app',
    stored: {
      'items-v2': [
        task('D-1', 'Other work', { session: 's0', project: '/other' }),
        task('D-2', 'Left from yesterday', { session: 's0', project: '/app' }),
      ],
    },
  })
  const { start, say, end, list, run } = hands($)
  await start()
  expect(w.status).toBeUndefined()
  expect(await end('t0')).toBe('')

  await say('Rename the button')
  expect(await list()).toBe('1 open:\n- D-3: Rename the button')
  const note = await end('t1')
  expect(note.includes('Other work')).toBe(false)
  expect(note.includes('Left from yesterday')).toBe(false)

  const mine = await run('list')
  expect(mine).toContain('Left from yesterday')
  expect(mine.includes('Other work')).toBe(false)
  expect(await run('all')).toContain('Other work')
})

test("the agent cannot close another project's task by a wrong number; the person can", async ($, on) => {
  const w = world(on, { stored: { 'items-v2': [task('D-1', 'Other work', { session: 's0', project: '/other' })] } })
  const { start, tool, run } = hands($)
  await start()
  expect(await tool('close', { id: 'D-1', proof: 'done' })).toEqual({
    text: 'No task D-1 in this project. Nothing else open.',
    isError: true,
  })
  expect((await tool('drop', { id: 'D-1', reason: 'x' })).isError).toBe(true)
  expect(w.saved().filter(one => one.status !== 'open')).toEqual([])
  expect(await run('done D-1')).toContain('D-1 closed.')
})

test('one number held twice after a failed write closes only this session’s task', async ($, on) => {
  const w = world(on, {
    stored: {
      'items-v2': [
        task('D-1', 'Theirs', { session: 's2', project: '/app' }),
        task('D-1', 'Mine', { session: 's1', project: '/app' }),
      ],
    },
  })
  const { start, tool } = hands($)
  await start()
  await tool('close', { id: 'D-1', proof: 'done' })
  expect(w.saved().map(one => [one.text, one.status])).toEqual([['Theirs', 'open'], ['Mine', 'done']])
})

test('two sessions write the same list and neither loses a task', async ($, on) => {
  const w = world(on)
  const { start, say } = hands($)
  await start()
  await say('Mine')
  // The other session saves its own task between two of ours.
  const held = w.stored.get('items-v2')!
  w.stored.set('items-v2', {
    value: [...(held.value as any[]), task('D-2', 'Theirs', { session: 's2', project: '/app' })],
    version: held.version + 1,
  })
  await say('Mine too')

  expect(w.saved().map(one => [one.id, one.text])).toEqual([
    ['D-1', 'Mine'],
    ['D-2', 'Theirs'],
    ['D-3', 'Mine too'],
  ])
})

test('a 1.x list is carried over whole, out of the way, and its own copy is left alone', async ($, on) => {
  const old = [task('D-1', 'Old open ask'), task('D-2', 'Old closed ask', { status: 'done', note: 'p' })]
  const w = world(on, { stored: { 'items-v1': old } })
  const { start, say, end, list, run } = hands($)
  await start()
  expect(w.status).toBeUndefined()
  expect(await end('t0')).toBe('')

  await say('A new ask')
  expect(await list()).toBe('1 open:\n- D-3: A new ask')
  expect(w.saved().length).toBe(3)
  expect(await run('all')).toContain('D-1: Old open ask')
  expect(w.stored.get('items-v1')!.value).toEqual(old)
})

test('a restart of the same session keeps its tasks', async ($, on) => {
  const w = world(on, {
    stored: { 'items-v2': [task('D-4', 'Kept across a restart', { session: 's1', project: '/app' })] },
  })
  const { start, list } = hands($)
  await start()
  expect(await list()).toBe('1 open:\n- D-4: Kept across a restart')
  expect(w.status).toBe('1 open ask')
})

test('/clear starts a clean slate; what was open stays in the project', async ($, on) => {
  const w = world(on)
  const { start, say, list, run } = hands($)
  await start()
  await say('Before the clear')
  await ($ as any).session.end({ reason: 'clear', sessionId: 's1' })
  expect(w.status).toBeUndefined()
  w.session = 's2'

  expect(await list()).toBe('Nothing open.')
  expect(await run('list')).toContain('Before the clear')
})

test('what was still queued when the app quit is an open ask, not one taken back', async ($, on) => {
  const mine = { session: 's1', project: '/app', over: 't-old' }
  const stored = {
    'items-v2': [task('D-1', 'Add CSV export', mine), task('D-2', 'Where are the logs?', { ...mine, kind: 'question' })],
  }
  world(on, { stored })
  const { start, say, end, list } = hands($)
  await start()
  await say('Hello, fix the header')
  const note = await end('t1')
  expect(note).toContain('D-1')
  expect(note).toContain('D-2')
  await say('Fix the footer')
  expect(await list()).toContain('4 open')
})

test('the same after a resume inside a running app', async ($, on) => {
  const old = task('D-1', 'Add CSV export', { session: 's9', project: '/app', over: 't-old' })
  const w = world(on, { isStateBySession: true, stored: { 'items-v2': [old] } })
  const { start, say, begin, list } = hands($)
  await start()
  await say('Fix the header')
  w.session = 's9'
  await say('Fix the footer')
  await begin('t2')
  await say('Update the docs')
  expect(await list()).toContain('D-1: Add CSV export')
})

test('an ask still queued at a /clear is open when the person comes back to that session', async ($, on) => {
  const w = world(on)
  const { start, say, begin, shown } = hands($)
  await start()
  await say('Fix the header')
  await begin('t1')
  await say('Add CSV export', { turnId: 't1' })
  await ($ as any).session.end({ reason: 'clear', sessionId: 's1' })
  w.session = 's2'
  await say('Something else')
  w.session = 's1'
  await say('Fix the footer')
  expect(await shown()).toContain('D-2: Add CSV export')
})

test('capture and the reminder go on after /clear', async ($, on) => {
  const w = world(on, { isStateBySession: true })
  const { start, say, end } = hands($)
  await start()
  await say('Before the clear')
  await ($ as any).session.end({ reason: 'clear', sessionId: 's1' })
  w.session = 's2'

  // No session.start comes after a /clear.
  const { context } = await say('After the clear')
  expect(context.join('')).toContain('mcp__drive-by__close')
  expect(w.saved().map(one => [one.text, one.session])).toEqual([
    ['Before the clear', 's1'],
    ['After the clear', 's2'],
  ])
  expect(w.status).toBe('1 open ask')
  const reminder = await end()
  expect(reminder).toContain('After the clear')
  expect(reminder).not.toContain('Before the clear')
})

test('a turn after /clear or a resume reads the list again', async ($, on) => {
  const stored = { 'items-v2': [task('D-7', 'Asked last week', { session: 's9', project: '/app' })] }
  const w = world(on, { isStateBySession: true, stored })
  const { start, begin } = hands($)
  await start()
  expect(w.status).toBeUndefined()
  w.session = 's9'
  await begin('t1')
  expect(w.status).toBe('1 open ask')
})

test('the person closes, drops and adds from the prompt', async ($, on) => {
  const w = world(on)
  const { start, run } = hands($)
  await start()
  expect(await run('add Rename the button')).toContain('Logged D-1')
  await run('add Update the docs')
  expect(await run('done D-1')).toContain('D-1 closed')
  expect(await run('drop 2')).toContain('D-2 dropped')
  expect(await run()).toBe('Nothing open. The pane is open.')
  expect(await run('done')).toContain('/drive-by done D-3')
  expect(w.saved().map(one => one.status)).toEqual(['done', 'dropped'])
})

test('closed history is bounded, open tasks never are', async ($, on) => {
  const many = Array.from({ length: 700 }, (_, i) =>
    task(`D-${i + 1}`, `t${i + 1}`, { status: i < 100 ? 'open' : 'done', session: 's0', project: '/x' }),
  )
  const w = world(on, { stored: { 'items-v2': many } })
  const { start, say } = hands($)
  await start()
  await say('One more')
  expect(w.saved().filter(one => one.status === 'open').length).toBe(101)
  expect(w.saved().filter(one => one.status === 'done').length).toBe(500)
  expect(w.saved().at(-1).id).toBe('D-701')
})
