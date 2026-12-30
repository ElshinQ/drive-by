export type ItemStatus = 'open' | 'done' | 'dropped'

export type Item = {
  id: string
  text: string
  status: ItemStatus
  source: 'auto' | 'agent'
  createdAt: number
  closedAt?: number
  note?: string
  /** A plain question closes itself once the turn has answered it. Absent: an ask. */
  kind?: 'question'
  /** The session that logged it. Absent on a task from version 1. */
  session?: string
  /** The project it was logged in. Absent on a task from version 1. */
  project?: string
  /** The turn it was typed over, until the agent has read it. Means nothing once that process ended. */
  over?: string
  /** The agent was reminded of it. */
  isReminded?: true
}

export type Here = { session: string; project: string }

declare module 'claude-code' {
  interface PluginState {
    'drive-by': {
      items: Shaped<Item[]>
      here: Here
      asked: boolean
      briefed: boolean
      showClosed: boolean
      showElsewhere: boolean
    }
  }
}
