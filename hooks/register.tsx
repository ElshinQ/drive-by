import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { callRow, pane } from './draw'
import {
  add, due, finish, forgetReminders, load, locate, received, refresh, remove, reopen, settle, showStatus, takeBack,
  view,
} from './tasks'
import type { Item } from '../types'
import type { IsQueued, Reach } from './tasks'
import {
  briefText, clip, endsOnQuestion, fullText, isAck, isQuestion, openText, questionText, readIds, reminderText, restText,
  shortText, sorted, typed,
} from './text'

const PANE = 'drive-by'
const TOOL = 'mcp__drive-by__'

// True when the running turn put a question to the person: the reminder then waits for the reply.
const asked = atom({ plugin: 'drive-by', key: 'asked' } as const, false)
// True once the agent has read the full note in this context. Later notes are short.
const briefed = atom({ plugin: 'drive-by', key: 'briefed' } as const, false)
const showClosed = atom({ plugin: 'drive-by', key: 'showClosed' } as const, false)
const showElsewhere = atom({ plugin: 'drive-by', key: 'showElsewhere' } as const, false)

// Messages a person sends: the terminal, the desktop app (sdk), the phone bridge.
const PERSON = new Set(['composer', 'sdk', 'bridge', 'unclassified'])

// Background work that comes back to the session by itself. A shell may be a server that never ends.
const RETURNS = new Set(['subagent', 'workflow', 'teammate'])

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

// "D-3", "d-3, D-4", "3 4" name tasks.
const idsOf = (v: unknown) => [...new Set((str(v).match(/\d+/g) ?? []).map(n => `D-${Number(n)}`))]

// isInteractive is false in the desktop app too, so the engine's own "attended" mark decides.
async function isAttended($: EngineInterface) {
  const env: Record<string, string> = await $.process.hookEnv().catch(() => ({}))
  const mark = env.CLAUDE_CODE_SESSION_ATTENDED
  return mark === undefined ? (await $.session.surfaces()).length > 0 : mark === '1'
}

async function arrive($: EngineInterface) {
  await $.command.register({
    name: 'drive-by',
    description: 'Show your open asks, or close one: done D-3, drop D-3, add <text>, list, all',
    argumentHint: '[done|drop|add|list|all]',
    immediate: true,
  })
  await $.tool.register({
    name: 'list',
    title: 'Drive-by list',
    description: "List the open drive-by tasks: what the user asked for in this session and is not closed yet.",
    isReadOnly: true,
    isDeferred: false,
  })
  await $.tool.register({
    name: 'add',
    title: 'Drive-by add',
    description:
      'Log drive-by tasks. Use it only to split one message whose parts finish at different times (give its id as "from"), or to log an ask that was not captured.',
    inputSchema: {
      type: 'object',
      properties: {
        texts: { type: 'array', items: { type: 'string' }, description: 'The asks, one short sentence each.' },
        from: { type: 'string', description: 'The task these replace, for example D-3. It is dropped as split.' },
      },
      required: ['texts'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'close',
    title: 'Drive-by close',
    description:
      'Mark drive-by tasks done. Proof is required: the file and line, commit, test run or output that shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The task id, for example D-3. Several with one proof: "D-3, D-4".' },
        proof: { type: 'string', description: 'Evidence that it is done, in a few words.' },
      },
      required: ['id', 'proof'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'drop',
    title: 'Drive-by drop',
    description:
      'Drop drive-by tasks that need no work. A reason is required, for example "answered in chat", "duplicate of D-2", "the user withdrew it".',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The task id, for example D-3. Several with one reason: "D-3, D-4".' },
        reason: { type: 'string', description: 'Why no work is needed, in a few words.' },
      },
      required: ['id', 'reason'],
    },
    isDeferred: false,
  })
  await load($)
}

// This session's open tasks. The agent is not told of a message it was never given.
async function openOnes($: EngineInterface, isHidden: IsQueued = () => false) {
  await locate($)
  const { list, here } = await view($)
  return sorted(list, here).open.filter(one => !isHidden(one))
}

async function end(
  $: EngineInterface,
  ids: readonly string[],
  status: 'done' | 'dropped',
  note: string,
  reach: Reach,
  isHidden?: IsQueued,
) {
  const { closed, before, missing } = await finish($, ids, status, clip(note, 400), reach)
  const said = [
    closed.length > 0 && `${closed.join(', ')} ${status === 'done' ? 'closed' : 'dropped'}.`,
    before.length > 0 && `${before.join(', ')} ${before.length > 1 ? 'were' : 'was'} already closed.`,
    missing.length > 0 && `No task ${missing.join(', ')}${reach === 'project' ? ' in this project' : ''}.`,
    restText(await openOnes($, isHidden)),
  ]
  return { result: said.filter(Boolean).join(' '), isFound: closed.length + before.length > 0 }
}

async function runCommand($: EngineInterface, args: string) {
  const [verb = '', ...words] = args.trim().split(/\s+/)
  const rest = words.join(' ')
  if (verb === 'add' && rest) {
    const [made] = await add($, [rest], 'auto')
    return `Logged ${made?.id}. ${restText(await openOnes($))}`
  }
  if (verb === 'done' || verb === 'close' || verb === 'drop') {
    const ids = idsOf(rest)
    if (ids.length === 0) return `Name the task: /drive-by ${verb} D-3`
    const isDone = verb !== 'drop'
    return (await end($, ids, isDone ? 'done' : 'dropped', isDone ? 'Closed by you' : 'Dropped by you', 'any')).result
  }
  await load($)
  const { list, here } = await view($)
  const text = fullText(list, here, verb === 'all')
  if (verb === 'list' || verb === 'all') return text
  const { isPlaced } = await $.ui.open({ id: PANE, title: 'Drive-by' })
  if (!isPlaced) return text
  const { length } = await openOnes($)
  return `${length > 0 ? `${length} open.` : 'Nothing open.'} The pane is open.`
}

export const register: Register = (on, options) => {
  const remindAtTurnEnd = options.remindAtTurnEnd !== false
  const skipShortReplies = options.skipShortReplies !== false
  const openAtStart = options.openAtStart === true

  // True where a person is at the session: a terminal, the desktop app, a phone. False in a
  // script run (claude -p, an SDK host): there the mod adds nothing, reads nothing, saves nothing.
  // A variable and not $.state: a /clear empties that and raises no session.start.
  let isLive = false
  // True once a note was seen to reach the agent. Until then nothing is judged by a missing note.
  let isNoteSeen = false
  // The main loop's turns of this process, since the last /clear or resume.
  const turns = new Set<string>()
  const isQueued = (one: Item) => isNoteSeen && one.over !== undefined && turns.has(one.over)

  on('session.start', async ($, e, next) => {
    isLive = e.isInteractive || (await isAttended($))
    if (isLive) {
      await arrive($)
      if (openAtStart) void $.ui.open({ id: PANE, title: 'Drive-by' })
    }
    return next(e)
  })

  // A phone or an app joined a session that started with nobody there.
  on('session.attach', async ($, e, next) => {
    if (!isLive) {
      isLive = true
      await arrive($)
    }
    return next(e)
  })

  // After a /clear the next prompt runs under a new session id, with nothing open and nothing queued.
  on('session.end', ($, e, next) => {
    turns.clear()
    if (e.reason === 'clear') $.ui.status(undefined)
    return next(e)
  })

  // A compaction may have summarised the notes away: tell the agent again.
  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && done.skip === undefined && isLive) {
      await update($, briefed, () => false)
      await forgetReminders($)
    }
    return done
  })

  on('command.run', { command: 'drive-by' }, async ($, e) => ({
    text: await runCommand($, e.args),
    isTextDisplayOnly: true,
  }))

  // Every message the person sends becomes a task.
  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !PERSON.has(e.origin.kind) || !isLive) return next(e)
    const text = typed(e.text)
    if (text === '' || (skipShortReplies && isAck(text))) return next(e)

    await takeBack($, isQueued, e.turnId ? text : undefined)
    const kind = isQuestion(text) ? ('question' as const) : undefined
    const [item] = await add($, [text], 'auto', { kind, over: e.turnId })
    if (!item) return next(e)
    const note = kind ? questionText(item.id) : (await read($, briefed)) ? shortText(item.id) : briefText(item.id)
    const entered = await next({ ...e, context: [...(e.context ?? []), note] })
    if (entered.drop !== undefined) await remove($, item.id)
    else if (!kind) await update($, briefed, () => true)
    return entered
  }).catch(($, e, next) => next(e))

  // The engine appends a message's note when the agent reads the message: at once from an idle
  // session, between two steps of a turn that runs, or at the start of the next turn.
  on('session.append', { door: 'hook-context' }, async ($, e, next) => {
    const ids = e.agentId === undefined && isLive ? readIds(wordsOf(e.message.content)) : []
    if (ids.length > 0) {
      isNoteSeen = true
      await received($, ids)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: /^mcp__drive-by__list$/ }, async $ => {
    await load($)
    return { result: openText(await openOnes($, isQueued)) }
  }).catch(() => ({ result: 'drive-by: the tool failed.', isError: true as const }))

  on('tool.call', { tool: /^mcp__drive-by__add$/ }, async ($, e) => {
    const input = e as Record<string, unknown>
    const texts = (Array.isArray(input.texts) ? input.texts : [input.text]).map(str).filter(Boolean)
    if (texts.length === 0) return { result: 'texts is required: the asks, one sentence each.', isError: true }
    const made = await add($, texts, 'agent')
    const from = idsOf(input.from)
    const ids = made.map(one => one.id).join(', ')
    if (from.length > 0) await finish($, from, 'dropped', `Split into ${ids}`, 'project')
    const place = from.length > 0 ? ` in place of ${from.join(', ')}` : ''
    return { result: `Logged ${ids}${place}. ${restText(await openOnes($, isQueued))}` }
  }).catch(() => ({ result: 'drive-by: the tool failed.', isError: true as const }))

  on('tool.call', { tool: /^mcp__drive-by__close$/ }, async ($, e) => {
    const input = e as Record<string, unknown>
    const proof = str(input.proof)
    if (!proof) return { result: 'proof is required to close a task.', isError: true }
    const { result, isFound } = await end($, idsOf(input.id), 'done', proof, 'project', isQueued)
    return isFound ? { result } : { result: result || 'id is required.', isError: true }
  }).catch(() => ({ result: 'drive-by: the tool failed.', isError: true as const }))

  on('tool.call', { tool: /^mcp__drive-by__drop$/ }, async ($, e) => {
    const input = e as Record<string, unknown>
    const reason = str(input.reason)
    if (!reason) return { result: 'reason is required to drop a task.', isError: true }
    const { result, isFound } = await end($, idsOf(input.id), 'dropped', reason, 'project', isQueued)
    return isFound ? { result } : { result: result || 'id is required.', isError: true }
  }).catch(() => ({ result: 'drive-by: the tool failed.', isError: true as const }))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && isLive) {
      turns.add(e.turnId)
      if (await read($, asked)) await update($, asked, () => false)
      await refresh($)
    }
    return next(e)
  })

  // The desktop app's wrap-up box. Watched, never changed: a question in it is the person's to answer.
  on('tool.call', { tool: /^mcp__ccd_turn__wrap_up$/ }, async ($, e, next) => {
    const input = e as Record<string, unknown>
    const isQuestionBox = str(input.ask) !== '' || (Array.isArray(input.actions) && input.actions.length > 0)
    if (input.agentId === undefined && isQuestionBox) await update($, asked, () => true)
    return next(e)
  }).catch(($, e, next) => next(e))

  // The turn is about to end. Each open ask is raised once, inside this turn.
  on('classic.Stop', async ($, e, next) => {
    const below = await next(e)
    if (!remindAtTurnEnd || e.stop_hook_active || below.block || below.preventContinuation) return below
    if (!isLive || (await read($, asked)) || endsOnQuestion(e.last_assistant_message)) return below
    if ((e.background_tasks ?? []).some(one => RETURNS.has(one.type))) return below
    const list = await due($, isQueued)
    if (list.length === 0) return below
    return { ...below, additionalContext: [...(below.additionalContext ?? []), reminderText(list)] }
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined && isLive) {
      const isAnswer = e.reason === 'answer' && e.answer.trim() !== ''
      await settle($, !isAnswer ? 'cut' : endsOnQuestion(e.answer) ? 'asked' : 'answered')
      await showStatus($)
    }
    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    pane($.ui.resolve(e), {
      ...(await view($)),
      now: await $.clock.now(),
      surface: e.surface,
      columns: Math.max(20, e.props.bodyColumns),
      isGlance: e.props.placement === 'widget',
      isClosedShown: await read($, showClosed),
      isElsewhereShown: await read($, showElsewhere),
      onDone: one => finish($, [one.id], 'done', 'Closed by you', one),
      onDrop: one => finish($, [one.id], 'dropped', 'Dropped by you', one),
      onReopen: one => reopen($, one),
      onToggleClosed: () => update($, showClosed, v => !v),
      onToggleElsewhere: () => update($, showElsewhere, v => !v),
    }),
  )

  // In the terminal a drive-by call is one row. ctrl+o, an error and every other tool keep the engine's.
  on('ui.render', { component: 'ToolUse', surface: 'terminal' }, ($, e, next) => {
    const { tool, input, isRunning, isErrored, isInterrupted, isExpanded } = e.props
    if (!tool.startsWith(TOOL) || isErrored || isInterrupted || isExpanded) return next(e)
    return callRow($.ui.resolve(e), tool.slice(TOOL.length), (input ?? {}) as Record<string, unknown>, isRunning) ?? next(e)
  })

  on('ui.render', { component: 'ToolResult', surface: 'terminal' }, ($, e, next) => {
    if (!e.props.tool.startsWith(TOOL) || e.props.isErrored || e.props.isExpanded) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
}

// The text of a row's blocks.
function wordsOf(content: unknown) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(one => str((one as { text?: unknown } | null)?.text)).join('\n')
}
