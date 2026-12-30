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

test('a plain question costs nothing: no note, no reminder, closed once answered', async ($, on) => {
  const w = world(on)
  const { start, say, end, list } = hands($)
  await start()
  const entered = await say('What is 2+2?')
  expect(entered.context).toBeUndefined()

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
  const { start, say, end } = hands($)
  await start()
  await say('Check the backup job')

  await ($ as any).turn.start({ text: '', turnId: 't1' })
  await ($ as any).tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'r', ask: 'Seed it?', actions: [{ label: 'Yes' }] })
  expect(await end('t1')).toBe('')

  await ($ as any).turn.start({ text: '', turnId: 't2' })
  expect(await end('t2', { answer: 'I can do A or B. **Which one?**' })).toBe('')
  const agent = { id: 'a1', type: 'subagent', status: 'running', description: 'builds it' }
  expect(await end('t3', { stop: { background_tasks: [agent] } })).toBe('')
  expect(await end('t4', { stop: { stop_hook_active: true } })).toBe('')

  const server = { id: 'b1', type: 'shell', status: 'running', description: 'dev server' }
  expect(await end('t5', { stop: { background_tasks: [server] } })).toContain('D-1')
})

test('a message typed mid-turn: queued it waits for its own turn, delivered it counts now', async ($, on) => {
  world(on)
  const { start, say, end } = hands($)
  await start()
  await say('Queued behind the turn', { turnId: 't1' })
  expect(await end('t1')).toBe('')
  expect(await end('t2')).toContain('D-1')

  await say('Read while it works', { turnId: 't3' })
  await ($ as any).session.append({
    door: 'delivery',
    origin: { kind: 'composer' },
    uuid: 'u1',
    message: {
      type: 'attachment',
      name: 'queued_command',
      role: 'user',
      content: [{ type: 'text', text: 'The user sent a new message while you were working:\nRead while it works\n' }],
    },
  })
  expect(await end('t3')).toContain('D-2')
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
