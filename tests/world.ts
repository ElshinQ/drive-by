// The engine beneath the mod, for the tests: one session, and the store that sessions share.

export const PERSON = { kind: 'composer' } as const
export const APP = { kind: 'sdk' } as const

export const PANE = {
  plugin: 'drive-by',
  component: 'Pane',
  requestId: 'drive-by',
  props: {
    title: 'Drive-by',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

type Setup = {
  attended?: '0' | '1'
  session?: string
  project?: string
  stored?: Record<string, unknown>
  isStoreBroken?: boolean
  /** Keep plugin state by session id, as the engine does: a /clear then starts it empty. */
  isStateBySession?: boolean
}

export function world(on: any, setup: Setup = {}) {
  const w = {
    session: setup.session ?? 's1',
    project: setup.project ?? '/app',
    now: 1_000,
    prompts: [] as string[],
    tools: [] as string[],
    opened: 0,
    status: undefined as string | undefined,
    drop: undefined as string | undefined,
    isStoreBroken: setup.isStoreBroken ?? false,
    stored: new Map<string, { value: unknown; version: number }>(
      Object.entries(setup.stored ?? {}).map(([key, value]) => [key, { value, version: 1 }]),
    ),
    saved: () => (w.stored.get('items-v2')?.value ?? []) as any[],
  }

  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ATTENDED: setup.attended ?? '1' } }))
  on('session.surfaces', () => ({ value: [] }))
  on('session.id', () => ({ value: w.session }))
  on('session.root', () => ({ value: w.project }))
  on('session.repo', () => ({ value: null }))
  on('command.register', () => ({ value: { command: 'drive-by' } }))
  on('tool.register', (_: unknown, e: { name: string }) => {
    w.tools.push(e.name)
    return { value: { tool: `mcp__drive-by__${e.name}` } }
  })
  on('ui.open', () => {
    w.opened += 1
    return { value: { isPlaced: true } }
  })
  on('ui.status', (_: unknown, e: { text?: string }) => {
    w.status = e.text
    return { value: undefined }
  })
  on('clock.now', () => ({ value: w.now }))
  on('store.get', (_: unknown, e: { key: string }) => {
    if (w.isStoreBroken) return { deny: 'the disk is full' }
    const held = w.stored.get(e.key)
    return { value: held?.value, version: held?.version ?? 0 }
  })
  on('store.set', (_: unknown, e: { key: string; value: unknown; ifVersion?: number }) => {
    if (w.isStoreBroken) return { deny: 'the disk is full' }
    const version = w.stored.get(e.key)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    w.stored.set(e.key, { value: JSON.parse(JSON.stringify(e.value)), version: version + 1 })
    return { value: { isSet: true, version: version + 1 } }
  })
  if (setup.isStateBySession) {
    const state = new Map<string, { value: unknown; version: number }>()
    const at = (e: { plugin: string; key: string }) => `${w.session} ${e.plugin} ${e.key}`
    on('state.get', (_: unknown, e: any) => ({ value: state.get(at(e)) ?? { value: undefined, version: 0 } }))
    on('state.set', (_: unknown, e: any) => {
      const version = (state.get(at(e))?.version ?? 0) + 1
      state.set(at(e), { value: e.value, version })
      return { value: { isSet: true, version } }
    })
  }
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.attach', (_: unknown, e: { clientId: string }) => ({ clientId: e.clientId }))
  on('session.end', (_: unknown, e: { sessionId: string }) => ({ sessionId: e.sessionId }))
  on('session.compact', (_: unknown, e: { messages: unknown }) => ({ messages: e.messages }))
  on('prompt.submit', (_: unknown, e: { text: string; context?: string[] }) => {
    if (w.drop) return { drop: w.drop }
    w.prompts.push(e.text)
    return { text: e.text, context: e.context }
  })
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('classic.Stop', () => ({}))
  on('tool.call', () => ({ result: 'ok' }))
  return w
}

// What a test does to the session, in one word each.
export function hands($: any) {
  const tool = async (name: string, input: Record<string, unknown> = {}) => {
    const ran = await $.tool.call({ tool: `mcp__drive-by__${name}`, ...input })
    return { text: String(ran.result), isError: ran.isError === true }
  }
  let started = ''
  const begin = async (turnId: string) => {
    started = turnId
    await $.turn.start({ text: '', turnId })
  }
  // The engine appends a message's hidden note when the agent reads the message, as measured:
  // at once from an idle session, later for one typed over a turn.
  const read = (id: string) =>
    $.session.append({
      door: 'hook-context',
      origin: { kind: 'hook', event: 'prompt.submit' },
      uuid: `u-${id}`,
      message: {
        type: 'attachment',
        name: 'hook_additional_context',
        role: 'user',
        isMeta: true,
        content: [
          {
            type: 'text',
            text: `<system-reminder>\nprompt.submit hook additional context: [drive-by] Logged as ${id}. More words.\n</system-reminder>`,
          },
        ],
      },
    })
  const submit = (text: string, more: Record<string, unknown> = {}) =>
    $.prompt.submit({ text, origin: PERSON, wait: false, ...more })
  const run = async (args = '') => {
    const presentation = { isFullscreen: true, columns: 160 }
    return String((await $.command.run({ command: 'drive-by', args, origin: PERSON, presentation })).text)
  }
  return {
    tool,
    begin,
    read,
    /** A message on an engine that shows no note rows. */
    submit,
    list: async () => (await tool('list')).text,
    start: (how: Record<string, unknown> = {}) =>
      $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true, ...how }),
    say: async (text: string, more: Record<string, unknown> = {}) => {
      const entered = await submit(text, more)
      const id = /Logged as (D-\d+)/.exec((entered.context ?? []).join(''))?.[1]
      if (id && more.turnId === undefined) await read(id)
      return entered
    },
    // A turn and its natural end: turn.start, Stop, turn.complete, as the engine raises them.
    end: async (turnId = 't1', more: { answer?: string; stop?: Record<string, unknown> } = {}) => {
      if (started !== turnId) await begin(turnId)
      const answer = more.answer ?? 'Done.'
      const stop = await $.classic.Stop({
        stop_hook_active: false,
        last_assistant_message: answer,
        background_tasks: [],
        ...more.stop,
      })
      await $.turn.complete({ reason: 'answer', answer, durationMs: 1, isAborted: false, turnId })
      return (stop.additionalContext ?? []).join('\n') as string
    },
    interrupt: async (turnId = 't1') => {
      if (started !== turnId) await begin(turnId)
      await $.turn.complete({ reason: 'aborted', answer: '', durationMs: 1, isAborted: true, turnId })
    },
    run,
    /** The open list as the person sees it. */
    shown: () => run('list'),
  }
}

export const task = (id: string, text: string, more: Record<string, unknown> = {}) => ({
  id,
  text,
  status: 'open',
  source: 'auto',
  createdAt: 1,
  ...more,
})
