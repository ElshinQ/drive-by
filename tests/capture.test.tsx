import { expect, test } from 'claude-code/testing'

import { isAck, isQuestion, typed } from '../hooks/text'
import { APP, hands, world } from './world'

test('the desktop app: not "interactive" to the engine, but a person is there, so asks are logged', async ($, on) => {
  const w = world(on, { attended: '1' })
  const { start, say, list } = hands($)
  await start({ surface: null, isInteractive: false })
  const entered = await say('Also fix the RTL header', { origin: APP })

  expect(entered.context?.some((c: string) => c.includes('D-1'))).toBe(true)
  expect(await list()).toContain('D-1: Also fix the RTL header')
  expect(w.tools.length).toBe(4)
})

test('a script run (claude -p) gets no tools, no note and no saved task', async ($, on) => {
  const w = world(on, { attended: '0' })
  const { start, say, end } = hands($)
  await start({ surface: null, isInteractive: false })
  const entered = await say('Grade the lane', { origin: APP })

  expect(entered.context).toBeUndefined()
  expect(w.tools.length).toBe(0)
  expect(w.stored.size).toBe(0)
  expect(await end()).toBe('')
})

test('a person who attaches to a script run later is served from then on', async ($, on) => {
  const w = world(on, { attended: '0' })
  const { start, say, list } = hands($)
  await start({ surface: null, isInteractive: false })
  await ($ as any).session.attach({ surface: 'mobile', clientId: 'phone' })
  await say('Rename the button')

  expect(w.tools.length).toBe(4)
  expect(await list()).toContain('Rename the button')
})

test('commands, plugin prompts and notifications are not logged', async ($, on) => {
  world(on)
  const { start, say, list } = hands($)
  await start()
  await say('from a plugin', { origin: { kind: 'plugin', name: 'x' } })
  await say('a task ended', { origin: { kind: 'task-notification' } })
  await say('/status now', { command: { name: 'status', kind: 'prompt' } })
  await say('<task-notification><id>1</id></task-notification>', { origin: APP })

  expect(await list()).toBe('Nothing open.')
})

test('a prompt that another hook refuses leaves no task behind', async ($, on) => {
  const w = world(on)
  const { start, say, list } = hands($)
  await start()
  w.drop = 'refused'
  await say('Never entered')

  expect(await list()).toBe('Nothing open.')
  expect(w.status).toBeUndefined()
})

test('a store that fails never loses an ask, before or after it recovers', async ($, on) => {
  const w = world(on, { isStoreBroken: true })
  const { start, say, list } = hands($)
  await start()
  await say('Kept in memory')
  expect(await list()).toContain('D-1: Kept in memory')

  w.isStoreBroken = false
  await say('Saved again')
  const text = await list()
  expect(text).toContain('D-1: Kept in memory')
  expect(text).toContain('D-2: Saved again')
  expect(w.saved().length).toBe(2)
})

test('the first ask carries the full note, later ones a short one', async ($, on) => {
  world(on)
  const { start, say } = hands($)
  await start()
  const first = (await say('Rename the button')).context.join('')
  const second = (await say('Update the docs')).context.join('')

  expect(first).toContain('mcp__drive-by__close')
  expect(second).toContain('D-2')
  expect(second.length < 90).toBe(true)
})

test('short replies are skipped, asks that start like one are kept', async () => {
  for (const text of ['ok', 'Thanks!', 'go ahead', 'lgtm', 'yes.', 'ok, thanks', 'Yes, go ahead!', 'great 👍', 'B', '2.']) {
    expect([text, isAck(text)]).toEqual([text, true])
  }
  for (const text of ['ok, also rename the button', 'no, use blue', 'login', 'go to the next page', 'undo']) {
    expect([text, isAck(text)]).toEqual([text, false])
  }
})

test('short replies are kept when skipShortReplies is off', { options: { skipShortReplies: false } }, async ($, on) => {
  world(on)
  const { start, say, list } = hands($)
  await start()
  await say('ok')
  expect(await list()).toContain('D-1: ok')
})

test('a plain question is told from a request put as one', async () => {
  for (const text of [
    'What is 2+2?',
    "what's going on?",
    'Why did the build fail? And where are the logs?',
    'Is the server up?',
    'Did you push it?',
    'And which branch are we on?',
    'Do we have a staging server?',
    'Has the deploy finished?',
  ]) {
    expect([text, isQuestion(text)]).toEqual([text, true])
  }
  for (const text of [
    'Can you fix the header?',
    'Could you check the logs?',
    'What about adding a dark mode?',
    "Why don't we rename it?",
    'Is it possible to add a filter?',
    'Fix the header. Why did it break?',
    'Rename the button',
    'What is this? Remove it.',
    'Do the migration next?',
    'Do a full inspection?',
    'Do me a favour and fix the footer?',
    'Do you mind fixing the footer?',
    'Has to work on mobile too, ok?',
    'So, why is it still red, fix it?',
    'Why is it slow, please speed it up?',
    'Should the title be bold, make it so?',
    'Why isn’t the button blue like I asked?',
    "Why haven't you pushed?",
    'Why is the header still broken?',
    'What if you move the button to the left?',
    'When you are done, can we deploy?',
    'Is it too much to ask to make the logo bigger?',
    'Is there a way to export this?',
    'Where is the export button I asked for?',
    'How hard is it to add a filter?',
    'Why is there no logout button?',
    'Why does export crash - look into it?',
    'Are you going to do the header?',
    'Did you forget the tests?',
    'How do I get you to update the docs?',
    'What is wrong with the header?',
    'هل يمكنك إصلاح الصفحة؟',
  ]) {
    expect([text, isQuestion(text)]).toEqual([text, false])
  }
})

test('what the app wraps around a message is cut, a paste is named, or quoted when it holds the ask', async () => {
  expect(typed('<system-reminder>x</system-reminder>\nFix the header')).toBe('Fix the header')
  expect(typed('<ci-monitor-event>failed</ci-monitor-event>')).toBe('')
  expect(typed('Find out why this build fails on the server <pasted_content id="1">long log</pasted_content>')).toBe(
    'Find out why this build fails on the server [pasted text]',
  )
  expect(typed('<pasted_content id="1">Do the thing</pasted_content>')).toBe('Do the thing')
  // Few words of one's own: the ask is in the paste.
  expect(typed('<pasted_content id="1">Fix the login\nAdd export</pasted_content> thanks')).toBe(
    '[pasted: Fix the login Add export] thanks',
  )
  expect(typed('<my-card> does not render')).toBe('<my-card> does not render')
})
