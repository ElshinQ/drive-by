// The task list: one list in the plugin store, shared by every session, and the copy the pane draws.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Here, Item } from '../types'
import { isMine, isOpen, sorted, typed } from './text'

// Change the tag when Item's fields change: it declines what an earlier version
// stored, which outlives a reload.
const items = atom({ plugin: 'drive-by', key: 'items' } as const, [], { shape: 'items-2' })
const here = atom({ plugin: 'drive-by', key: 'here' } as const, { session: '', project: '' })

const KEY = 'items-v2'
// Version 1 kept one list with no session or project. It is read once and never written.
const OLD_KEY = 'items-v1'
const MAX_CLOSED = 500

const isItem = (v: unknown): v is Item => {
  const one = v as Item | null
  return typeof one?.id === 'string' && typeof one.text === 'string' && typeof one.status === 'string'
}
const asList = (v: unknown) => (Array.isArray(v) ? v.filter(isItem) : [])

const numberOf = (one: Item) => Number(one.id.slice(2)) || 0

// Closed tasks past the newest 500 go. An open one never does.
function bounded(list: Item[]) {
  let extra = list.filter(one => !isOpen(one)).length - MAX_CLOSED
  return extra <= 0 ? list : list.filter(one => isOpen(one) || extra-- <= 0)
}

// Which session and project this is. A /clear, a resume or a move changes them, so it is read each time.
export async function locate($: EngineInterface): Promise<Here> {
  const repo = await $.session.repo().catch(() => null)
  const now = { session: await $.session.id(), project: repo?.root ?? (await $.session.root()) }
  const held = await read($, here)
  if (held.session !== now.session || held.project !== now.project) await update($, here, () => now)
  return now
}

// What a drawing or an answer reads: the list, and where this session stands in it.
export async function view($: EngineInterface) {
  return { list: await read($, items), here: await read($, here) }
}

// The saved list, plus open tasks of this session that a failed write kept in memory alone.
async function whole($: EngineInterface, saved: unknown) {
  const list = saved === undefined ? asList(await $.store.get(OLD_KEY)) : asList(saved)
  const { session } = await read($, here)
  const held = new Set(list.map(one => `${one.session} ${one.id}`))
  const unsaved = (await read($, items)).filter(
    one => one.session === session && isOpen(one) && !held.has(`${one.session} ${one.id}`),
  )
  return [...list, ...unsaved]
}

async function save($: EngineInterface, edit: (list: Item[]) => Item[]) {
  // Another session may write between the read and the write: then read again.
  for (let tries = 0; tries < 8; tries++) {
    const saved = await $.store.get(KEY, { isVersioned: true })
    const next = bounded(edit(await whole($, saved.value)))
    const { isSet } = await $.store.set(KEY, next, { ifVersion: saved.version })
    if (isSet) return next
  }
  return undefined
}

export async function showStatus($: EngineInterface) {
  const { open } = sorted(await read($, items), await read($, here))
  // Claude Code writes the mod's name before this text.
  $.ui.status(open.length > 0 ? `${open.length} open ask${open.length > 1 ? 's' : ''}` : undefined)
}

// Every change goes through here. A store that fails never loses an ask: the list then stands in memory.
async function change($: EngineInterface, edit: (list: Item[]) => Item[]) {
  const saved = await save($, edit).catch(() => undefined)
  await update($, items, list => saved ?? edit([...list]))
  await showStatus($)
}

export async function load($: EngineInterface) {
  await locate($)
  const saved = await $.store
    .get(KEY)
    .then(value => whole($, value))
    .catch(() => undefined)
  if (saved) await update($, items, () => saved)
  await showStatus($)
}

// A /clear or a resume moved the conversation to another session id: its list is read again.
export async function refresh($: EngineInterface) {
  const held = await read($, here)
  if (held.session !== (await $.session.id())) await load($)
}

export async function add(
  $: EngineInterface,
  texts: readonly string[],
  source: Item['source'],
  more: Pick<Item, 'kind' | 'over'> = {},
) {
  const { session, project } = await locate($)
  const createdAt = await $.clock.now()
  let made: Item[] = []
  await change($, list => {
    const top = list.reduce((max, one) => Math.max(max, numberOf(one)), 0)
    made = texts.map((text, i) => ({
      id: `D-${top + 1 + i}`, text: typed(text), status: 'open', source, createdAt, session, project, ...more,
    }))
    return [...list, ...made]
  })
  return made
}

export async function remove($: EngineInterface, id: string) {
  const at = await locate($)
  await change($, list => list.filter(one => !(one.id === id && isMine(one, at))))
}

// The one task a number means. The pane names the task itself. Else this session's own comes first,
// then this project's; a task of another project is the person's alone to close.
export type Reach = 'project' | 'any' | Item

function pick(list: readonly Item[], id: string, reach: Reach, at: Here) {
  const named = list.filter(one => one.id === id)
  if (typeof reach === 'object') return named.find(one => one.session === reach.session)
  return (
    named.find(one => isMine(one, at)) ??
    named.find(one => one.project === at.project) ??
    (reach === 'any' ? named[0] : undefined)
  )
}

export async function finish(
  $: EngineInterface,
  ids: readonly string[],
  status: 'done' | 'dropped',
  note: string,
  reach: Reach,
) {
  const at = await locate($)
  const closedAt = await $.clock.now()
  let closed: string[] = []
  let before: string[] = []
  await change($, list => {
    const named = ids.flatMap(id => pick(list, id, reach, at) ?? [])
    closed = named.filter(isOpen).map(one => one.id)
    before = named.filter(one => !isOpen(one)).map(one => one.id)
    return list.map(one =>
      named.includes(one) && isOpen(one) ? { ...one, status, closedAt, note, over: undefined } : one,
    )
  })
  return { closed, before, missing: ids.filter(id => !closed.includes(id) && !before.includes(id)) }
}

export async function reopen($: EngineInterface, task: Item) {
  const at = await locate($)
  await change($, list => {
    const named = pick(list, task.id, task, at)
    return list.map(one =>
      one === named
        ? { ...one, status: 'open', closedAt: undefined, note: undefined, kind: undefined, isReminded: undefined }
        : one,
    )
  })
}

// Changes this session's open tasks, and writes only when one of them changes.
async function touch($: EngineInterface, edit: (one: Item) => Item) {
  const at = await locate($)
  const isTouched = (one: Item) => isMine(one, at) && isOpen(one)
  const list = await read($, items)
  if (!list.some(one => isTouched(one) && edit(one) !== one)) return
  await change($, all => all.map(one => (isTouched(one) ? edit(one) : one)))
}

const TAKEN_BACK = 'Taken back before the agent read it'

// The agent has read these messages: they count for the turn that runs.
export async function received($: EngineInterface, ids: readonly string[]) {
  const at = await locate($)
  const isNews = (one: Item) =>
    ids.includes(one.id) && isMine(one, at) && (isOpen(one) ? one.over !== undefined : one.note === TAKEN_BACK)
  if (!(await read($, items)).some(isNews)) return
  await change($, list =>
    list.map(one =>
      isNews(one) ? { ...one, status: 'open', over: undefined, closedAt: undefined, note: undefined } : one,
    ),
  )
}

// Queued messages the person pulled back: nobody will read them. With `text`, only those whose words
// the new message holds. Without, all that are unread: the session was idle, so nothing is queued.
export async function takeBack($: EngineInterface, text?: string) {
  const closedAt = await $.clock.now()
  await touch($, one =>
    one.over && (text === undefined || text.includes(one.text))
      ? { ...one, status: 'dropped', closedAt, note: TAKEN_BACK, over: undefined }
      : one,
  )
}

// The asks the agent has not been told about yet. They are marked, so each is raised once.
// One it has not read waits: it is queued for the next turn, or was pulled back. An engine that
// shows no notes cannot tell, and there it counts as read.
export async function due($: EngineInterface, isNoteSeen: boolean) {
  const { open } = sorted(await read($, items), await locate($))
  const list = open.filter(one => !one.kind && !one.isReminded && !(isNoteSeen && one.over))
  const ids = new Set(list.map(one => one.id))
  await touch($, one => (ids.has(one.id) ? { ...one, isReminded: true } : one))
  return list
}

export async function forgetReminders($: EngineInterface) {
  await touch($, one => (one.isReminded ? { ...one, isReminded: undefined } : one))
}

// A turn has ended. The plain questions it has read close on an answer, and stay open on a question
// back. A turn cut short leaves them as asks, unless a newer message cut it: the engine then puts
// both to the agent in the next turn.
export async function settle($: EngineInterface, turnId: string, end: 'answered' | 'asked' | 'cut') {
  const closedAt = await $.clock.now()
  const isJoined = (await read($, items)).some(one => one.over === turnId)
  await touch($, one => {
    if (one.kind !== 'question' || one.over || end === 'asked') return one
    if (end === 'answered') return { ...one, status: 'done', closedAt, note: 'Answered in chat' }
    return isJoined ? one : { ...one, kind: undefined }
  })
}
