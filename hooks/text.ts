// Reading what a person typed, and the words the mod says back. No engine in here.
import type { Here, Item } from '../types'

const MAX_TEXT = 600

export const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, n - 1)}…` : text)

// One line, for a row or a note.
export const line = (text: string, n: number) => clip(text.replace(/\s+/g, ' ').trim(), n)

// Blocks an app puts around a message. They are not the person's words.
const WRAPPED =
  /<(system-reminder|task-notification|ci-monitor-event|side-sessions-event|artifact-view-context|command-(?:name|message|args)|local-command-(?:stdout|stderr|caveat)|bash-(?:input|stdout|stderr))\b[^>]*>[\s\S]*?<\/\1>/g
const PASTED = /<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content>/g

// The message as the person typed it: wrappers cut, a paste named and not copied,
// unless the paste is the whole message.
export function typed(raw: string) {
  const text = raw.replace(WRAPPED, '').trim()
  const own = text.replace(PASTED, '').trim()
  const kept = own === '' ? text.replace(PASTED, '$1') : text.replace(PASTED, '[pasted text]')
  return clip(kept.trim(), MAX_TEXT)
}

// Short replies carry no ask: "ok", "yes, go ahead", "great, thanks", or a menu pick ("B", "2.").
const ACK =
  /^(?:(?:ok|okay|k|yes|yeah|yep|yup|y|no|nope|n|thanks|thank you|thx|ty|cool|nice|great|perfect|good|awesome|excellent|sure|go|go ahead|go on|go for it|keep going|carry on|continue|proceed|do it|lgtm|done|got it|sounds good|looks good|please|👍|🙏|✅|👌)(?:[\s.,!]+|$))+$/iu
const PICK = /^[a-z0-9][.)]?$/i

export const isAck = (text: string) => {
  const reply = text.trim()
  return reply.length <= 60 && (ACK.test(reply) || PICK.test(reply))
}

const ASKS = /^(?:(?:and|but|so|also|ok|hey|hi)[\s,]+)*(what|which|who|whose|when|where|why|how|is|are|am|was|were|do|does|did|has|have|had|should)(['’]?(s|re|m|d))?\b/i
// A request put as a question stays an ask.
const REQUESTS = /\b(what|how) about\b|\bwhy (don['’]?t|not)\b|\b(can|could|would|will) you\b|\bis (it|that) possible\b|\bis there (a|any) (way|chance)\b/i

// True when every sentence of a short message only asks for an answer.
export function isQuestion(text: string) {
  if (text.length > 300) return false
  const sentences = text.split(/(?<=[.?!])\s+|\n+/).map(one => one.trim()).filter(Boolean)
  return (
    sentences.length > 0 &&
    sentences.every(one => one.endsWith('?') && ASKS.test(one) && !REQUESTS.test(one))
  )
}

// The turn's last words ask the person something.
export const endsOnQuestion = (answer: string | undefined) => /[?؟][\s*_`"')\]]*$/.test(answer ?? '')

export const isOpen = (one: Item) => one.status === 'open'
export const isMine = (one: Item, here: Here) => one.session === here.session

// The list as a person reads it: this session, earlier in this project, everywhere else.
export function sorted(list: readonly Item[], here: Here) {
  const mine = list.filter(one => isMine(one, here))
  const others = list.filter(one => !isMine(one, here) && isOpen(one))
  return {
    open: mine.filter(isOpen),
    closed: mine.filter(one => !isOpen(one)),
    earlier: others.filter(one => one.project === here.project),
    elsewhere: others.filter(one => one.project !== here.project),
  }
}

const rows = (list: readonly Item[]) => list.map(one => `- ${one.id}: ${clip(one.text, 300)}`).join('\n')

export const openText = (open: readonly Item[]) =>
  open.length === 0 ? 'Nothing open.' : `${open.length} open:\n${rows(open)}`

export function fullText(list: readonly Item[], here: Here, isAll: boolean) {
  const { open, earlier, elsewhere } = sorted(list, here)
  const parts = [openText(open)]
  if (earlier.length > 0) parts.push(`Earlier in this project, ${earlier.length} open:\n${rows(earlier)}`)
  if (isAll) {
    for (const project of new Set(elsewhere.map(one => one.project))) {
      const there = elsewhere.filter(one => one.project === project)
      parts.push(`${project ?? 'From version 1'}, ${there.length} open:\n${rows(there)}`)
    }
  } else if (elsewhere.length > 0) {
    parts.push(`${elsewhere.length} open in other projects: /drive-by all`)
  }
  return parts.join('\n\n')
}

export const restText = (open: readonly Item[]) =>
  open.length === 0
    ? 'Nothing else open.'
    : `${open.length} still open: ${clip(open.map(one => one.id).join(', '), 120)}.`

const TOOL = 'mcp__drive-by__'

export const briefText = (id: string) =>
  `[drive-by] Logged as ${id}. When all of it is done, call ${TOOL}close once with proof, before your final reply. ` +
  `If a part must wait, split it with ${TOOL}add (from: "${id}"). If it needs no work, call ${TOOL}drop with a reason. ` +
  'This is bookkeeping: do not mention it in your reply.'

export const shortText = (id: string) => `[drive-by] Logged as ${id}. Close or drop it the same way.`

export const reminderText = (due: readonly Item[]) =>
  `[drive-by] Still open: ${due.map(one => `${one.id} "${line(one.text, 80)}"`).join(', ')} - ` +
  'close with proof, drop with a reason, or say in one line what it waits for. Do not repeat your last reply.'

export const age = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const hours = Math.round(m / 60)
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`
}
