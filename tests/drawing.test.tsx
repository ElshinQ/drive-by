import { expect, test } from 'claude-code/testing'

import { scene } from '../hooks/scene'
import { PANE, hands, task, world } from './world'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

test('the pane shows the ask and the count, and Done closes it, on every surface', async ($, on) => {
  const w = world(on)
  const { start, say } = hands($)
  await start()

  for (const [i, surface] of SURFACES.entries()) {
    await say(`Rename lane ${i}`)
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: new RegExp(`^Rename lane ${i}$`) }))?.text).toBe(`Rename lane ${i}`)
    expect(await ui.find({ type: 'Text', text: /1 open/ })).toBeDefined()
    await ui.press({ key: `done-D-${i + 1}` })
    expect(await ui.find({ type: 'Text', text: /Nothing open/ })).toBeDefined()
    await ui.unmount()
  }
  expect(w.saved().every(one => one.status === 'done')).toBe(true)
})

test('the terminal gets no scene, not even an empty row for one', async ($, on) => {
  world(on)
  await hands($).start()
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ type: 'Svg' } as any)).toBeUndefined()
  await terminal.unmount()
  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desktop.find({ type: 'Svg' } as any)).toBeDefined()
  await desktop.unmount()
})

test('an empty pane says what it is for', async ($, on) => {
  world(on)
  await hands($).start()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Nothing open/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /logged here/ })).toBeDefined()
  await ui.unmount()
})

test('earlier and other-project tasks sit in their own sections, the second folded away', async ($, on) => {
  world(on, {
    stored: {
      'items-v2': [
        task('D-1', 'Other work', { session: 's0', project: '/other' }),
        task('D-2', 'Left from yesterday', { session: 's0', project: '/app' }),
      ],
    },
  })
  await hands($).start()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Earlier in this project/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Left from yesterday/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Other work/ })).toBeUndefined()

  await ui.press({ key: 'toggle-elsewhere' })
  expect(await ui.find({ type: 'Text', text: /Other work/ })).toBeDefined()
  await ui.unmount()
})

test('closed tasks unfold with their proof and can be reopened', async ($, on) => {
  const w = world(on)
  const { start, say, tool } = hands($)
  await start()
  await say('Fix the header')
  await tool('close', { id: 'D-1', proof: 'header.tsx:12' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'toggle-closed' })
  expect(await ui.find({ type: 'Text', text: /header\.tsx:12/ })).toBeDefined()
  await ui.press({ key: 'reopen-D-1' })
  expect(w.status).toBe('1 open ask')
  await ui.unmount()
})

test('a minimised pane is a glance, with nothing to press', async ($, on) => {
  world(on)
  const { start, say } = hands($)
  await start()
  await say('Fix the header')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } } as any)
  expect(await ui.find({ type: 'Text', text: /1 open/ })).toBeDefined()
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

const row = (tool: string, input: unknown, more: Record<string, unknown> = {}) => ({
  plugin: 'drive-by',
  component: 'ToolUse',
  requestId: 'toolu_1',
  surface: 'terminal',
  props: { tool_use_id: 'toolu_1', tool, input, isRunning: false, isErrored: false, isInterrupted: false, ...more },
})

test('in the terminal each drive-by call is one quiet row; every other row is untouched', async ($, on) => {
  world(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
  await hands($).start()
  const draw = async (it: any) => {
    const ui = await $.ui.mount(it)
    const isEngine = (await ui.find({ type: 'Text', text: /engine row/ })) !== undefined
    const isOurs = (await ui.find({ type: 'Text', text: /header\.tsx:12/ })) !== undefined
    await ui.unmount()
    return { isEngine, isOurs }
  }
  const close = ['mcp__drive-by__close', { id: 'D-1', proof: 'header.tsx:12' }] as const

  expect(await draw(row(...close))).toEqual({ isEngine: false, isOurs: true })
  expect(await draw(row(...close, { isExpanded: true }))).toEqual({ isEngine: true, isOurs: false })
  expect(await draw(row(...close, { isErrored: true }))).toEqual({ isEngine: true, isOurs: false })
  expect(await draw({ ...row(...close), surface: 'desktop' })).toEqual({ isEngine: true, isOurs: false })
  expect(await draw(row('Bash', { command: 'ls' }))).toEqual({ isEngine: true, isOurs: false })
})

test('the scene drives while tasks are open and parks at the flag when clear', async () => {
  const busy = scene([task('D-1', 'a')] as any)
  const calm = scene([task('D-1', 'a', { status: 'done' })] as any)
  expect(busy.includes('class="road"')).toBe(true)
  expect(busy.includes('class="wave"')).toBe(false)
  expect(calm.includes('class="wave"')).toBe(true)
  expect(calm.includes('prefers-reduced-motion')).toBe(true)
  expect(busy.length < 131072).toBe(true)
})
