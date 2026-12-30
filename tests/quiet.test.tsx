import { expect, test } from 'claude-code/testing'

import { hands, world } from './world'

test('nothing opens by itself; /drive-by opens the pane', async ($, on) => {
  const w = world(on)
  const { start, run } = hands($)
  await start()
  expect(w.opened).toBe(0)
  await run()
  expect(w.opened).toBe(1)
})

test('the pane opens at start for a person who asked for that', { options: { openAtStart: true } }, async ($, on) => {
  const w = world(on)
  await hands($).start()
  expect(w.opened).toBe(1)
})

test('a plain question makes no work: a note that says so, no reminder, closed once answered', async ($, on) => {
  const w = world(on)
  const { start, say, end, list } = hands($)
  await start()
  const note = (await say('What is 2+2?')).context.join('')
  expect(note).toContain('[drive-by] Logged as D-1, a plain question')
  expect(note).toContain('no tool call')

  expect(await end('t1', { answer: '4' })).toBe('')
  expect(await list()).toBe('Nothing open.')
  expect(w.saved()[0].status).toBe('done')
  expect(w.saved()[0].note).toBe('Answered in chat')
  expect(w.prompts).toEqual(['What is 2+2?'])
})

test('a question whose turn was interrupted is not taken as answered', async ($, on) => {
  world(on)
  const { start, say, end, interrupt, list } = hands($)
  await start()
  await say('Why does the build fail?')
  await interrupt('t1')
  expect(await list()).toContain('D-1')
  expect(await end('t2')).toContain('D-1')
})

test('an open ask is raised once, inside the turn, and never as a prompt of its own', async ($, on) => {
  const w = world(on)
  const { start, say, end } = hands($)
  await start()
  await say('Check the backup job')

  expect(await end('t1')).toContain('D-1 "Check the backup job"')
  expect(await end('t2')).toBe('')
  expect(w.prompts).toEqual(['Check the backup job'])
})

test('closing one task does not raise the others again; a new ask is raised alone', async ($, on) => {
  world(on)
  const { start, say, end, tool } = hands($)
  await start()
  await say('Check the backup job')
  await say('Rename the button')
  expect(await end('t1')).toContain('D-2')

  await tool('close', { id: 'D-2', proof: 'renamed' })
  expect(await end('t2')).toBe('')

  await say('Also update the docs')
  const note = await end('t3')
  expect(note).toContain('D-3')
  expect(note.includes('D-1')).toBe(false)
})

test('no reminder with remindAtTurnEnd off', { options: { remindAtTurnEnd: false } }, async ($, on) => {
  world(on)
  const { start, say, end } = hands($)
  await start()
  await say('Check the backup job')
  expect(await end()).toBe('')
})

test('the reminder waits while the turn ends on a question, on sub-agents, or on another hook', async ($, on) => {
  world(on)
  const { start, say, begin, end } = hands($)
  await start()
  await say('Check the backup job')

  await begin('t1')
  await ($ as any).tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Seed it?', actions: [{ label: 'Yes' }] })
  expect(await end('t1')).toBe('')

  expect(await end('t2', { answer: 'I can do A or B. **Which one?**' })).toBe('')
  const agent = { id: 'a1', type: 'subagent', status: 'running', description: 'builds it' }
  expect(await end('t3', { stop: { background_tasks: [agent] } })).toBe('')
  expect(await end('t4', { stop: { stop_hook_active: true } })).toBe('')

  const server = { id: 'b1', type: 'shell', status: 'running', description: 'dev server' }
  expect(await end('t5', { stop: { background_tasks: [server] } })).toContain('D-1')
})

test('a message typed mid-turn: queued it waits for its own turn, read it counts now', async ($, on) => {
  world(on)
  const { start, say, begin, read, end } = hands($)
  await start()
  await say('What is 2+2?')
  await begin('t1')
  await say('Queued behind the turn', { turnId: 't1' })
  expect(await end('t1')).toBe('')
  await read('D-2')
  expect(await end('t2')).toContain('D-2')

  await begin('t3')
  await say('<pasted_content id="1">a long trace</pasted_content> fix this crash', { turnId: 't3' })
  await read('D-3')
  expect(await end('t3')).toContain('D-3')
})

test('on an engine that shows no notes, a message typed mid-turn is never taken for one pulled back', async ($, on) => {
  world(on)
  const { start, submit, begin, end, list } = hands($)
  await start()
  await submit('Fix the header')
  await begin('t1')
  await submit('Create b.txt', { turnId: 't1' })
  await submit('Update the docs')
  expect(await list()).toContain('3 open')
  expect(await end('t1')).toContain('D-2')
})

test('a question typed mid-turn closes only in a turn that has read it', async ($, on) => {
  world(on)
  const { start, say, begin, read, end, shown } = hands($)
  await start()
  await begin('t1')
  await say('Where are the logs?', { turnId: 't1' })
  await say('Why is the build slow?', { turnId: 't1' })
  await end('t1', { answer: 'The header is fixed.' })
  expect(await shown()).toContain('2 open')

  await read('D-1')
  await end('t2', { answer: 'In /var/log.' })
  expect(await shown()).toBe('1 open:\n- D-2: Why is the build slow?')
  await read('D-2')
  await end('t3', { answer: 'It installs twice.' })
  expect(await shown()).toBe('Nothing open.')
})

test('a queued message the person pulls back leaves no ghost and no reminder', async ($, on) => {
  const w = world(on)
  const { start, say, begin, read, end, tool, list, shown } = hands($)
  await start()
  await say('Fix the header')
  await begin('t1')
  // Pulled back with the Up key, edited, sent again: the longer one holds the first.
  await say('Create b.txt', { turnId: 't1' })
  await say('Create b.txt with two lines', { turnId: 't1' })
  expect(await shown()).toBe('2 open:\n- D-1: Fix the header\n- D-3: Create b.txt with two lines')

  // Pulled back and rewritten: still listed, but the agent never read it, so it is not raised.
  await say('Creat c', { turnId: 't1' })
  await read('D-3')
  // The person sees it. The agent is not told of a message it was never given.
  expect(await shown()).toContain('D-4: Creat c')
  expect(await list()).not.toContain('D-4')
  expect((await tool('close', { id: 'D-1', proof: 'x' })).text).toBe('D-1 closed. 1 still open: D-3.')
  expect(await end('t1')).not.toContain('D-4')
  expect(await end('t2')).toBe('')
  // The next message finds the session idle: nothing is queued any more.
  await say('Create c.txt')
  expect(await shown()).not.toContain('D-4')
  expect(w.saved().find(one => one.id === 'D-4').note).toBe('Taken back before the agent read it')

  // Should the agent read it after all, it is an open ask again.
  await read('D-4')
  expect(await shown()).toContain('D-4: Creat c')
})

test('a message that only mentions a queued one does not take it back', async ($, on) => {
  world(on)
  const { start, say, begin, shown } = hands($)
  await start()
  await say('Rename the button')
  await begin('t1')
  await say('fix the header', { turnId: 't1' })
  await say('after you fix the header add a logout link', { turnId: 't1' })
  expect(await shown()).toContain('3 open')
})

test('words that look like a queued message do not count as reading it', async ($, on) => {
  world(on)
  const { start, say, begin, end, shown } = hands($)
  await start()
  await begin('t1')
  await say('Why?', { turnId: 't1' })
  await ($ as any).session.append({
    door: 'delivery',
    origin: { kind: 'peer' },
    uuid: 'u1',
    message: {
      type: 'attachment',
      name: 'queued_command',
      role: 'user',
      content: [{ type: 'text', text: 'Another session says: I wonder. Why? ok' }],
    },
  })
  await end('t1')
  expect(await shown()).toContain('D-1: Why?')
})

test('a question answered with a question stays open until the answer comes', async ($, on) => {
  world(on)
  const { start, say, end, list } = hands($)
  await start()
  await say('Is the header centred?')
  await end('t1', { answer: 'Which page do you mean?' })
  expect(await list()).toContain('D-1')
  await end('t2', { answer: 'Yes, on both pages.' })
  expect(await list()).toBe('Nothing open.')
})

test('a question cut short is an ask, also when another message was queued behind it', async ($, on) => {
  world(on)
  const { start, say, begin, read, interrupt, end, list } = hands($)
  await start()
  await say('Where are the logs?')
  await begin('t1')
  await say('Stop, fix the footer now', { turnId: 't1' })
  await interrupt('t1')
  await read('D-2')
  expect(await end('t2', { answer: 'Footer fixed.' })).toContain('D-1 "Where are the logs?"')
  expect(await list()).toContain('D-1')
})

test('after a compaction the agent is told again: full note, and one more reminder', async ($, on) => {
  world(on)
  const { start, say, end } = hands($)
  await start()
  await say('Check the backup job')
  expect(await end('t1')).toContain('D-1')

  const messages = [{ role: 'user', text: 'a summary', toolUses: [] }]
  await ($ as any).session.compact({ trigger: 'precompute', messages })
  expect(await end('t2')).toBe('')
  await ($ as any).session.compact({ trigger: 'auto', messages })
  expect(await end('t3')).toContain('D-1')
  expect((await say('Update the docs')).context.join('')).toContain('mcp__drive-by__close')
})

test('the status line follows every change and clears at zero', async ($, on) => {
  const w = world(on)
  const { start, say, tool } = hands($)
  await start()
  expect(w.status).toBeUndefined()
  await say('Rename the button')
  expect(w.status).toBe('1 open ask')
  await tool('add', { texts: ['Update the docs'] })
  expect(w.status).toBe('2 open asks')
  await tool('close', { id: 'D-1, D-2', proof: 'x.ts:1' })
  expect(w.status).toBeUndefined()
})
