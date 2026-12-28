// What the plugin knows of the transcript: each row the engine has drawn, in the transcript's
// order, and where a card that floats over the rows can go.
import type { EventOf } from 'claude-code'

import { BOTTOM_ROWS, HEADER_ROWS } from './screen'
import { idsIn } from './tokens'
import type { Shown } from '../types'

type RenderOf<C extends string> = Extract<EventOf['ui.render'], { component: C, surface: 'terminal' }>

/** The transcript rows: a card floats over the rows above the end of one of them. */
export const TRANSCRIPT = ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup', 'CommandOutput', 'TurnDuration', 'InfoNotice'] as const
export type Row = RenderOf<(typeof TRANSCRIPT)[number]>
type OnScreen = NonNullable<Row['props']['onScreen']>

/**
 * A transcript row: what it is, when it was first drawn and how many rows had been first drawn by
 * its latest drawing, which of its rows are on screen, the text of a composer prompt with
 * `[Image #N]` in it, and of a prompt whether it is stored or, as `sift` finds, waits in the queue.
 */
type Noted = { component: Row['component']; seen: number; drawnAt: number; onScreen: OnScreen | null | undefined; text?: string; isStored?: boolean; isWaiting?: boolean }

/** A row's id in the ledger: its `requestId`, marked for a tool's result, drawn under its call's. */
export const rowIdOf = (e: { component: string; requestId: string }) => e.component === 'ToolResult' ? `result-${e.requestId}` : e.requestId

/**
 * The message a row draws, as the transcript keeps it: a message row's id is the message's uuid
 * with its last group zeroed (Claude Code 2.1.332), a tool group's that of a message in it after
 * `collapsed-`, a tool row's the call's id, a result's after `result-` (`rowIdOf`).
 */
const messageOf = (rowId: string) => {
  const id = rowId.replace(/^(collapsed|result)-/, '')
  return id.startsWith('toolu_') ? id : id.slice(0, 23)
}

/**
 * A message as a ranged read of the transcript returns it (Claude Code 2.1.332): with its uuid and
 * its tool calls. Claude Code 2.1.325 refuses such a read and has no `uuid` in its types.
 */
export type Placed = { uuid?: string; toolUses: readonly { tool_use_id: string }[] }

/**
 * A prompt queued while a turn ran, as the session's file stores it: no message, an attachment
 * after the messages `after` names, newest first.
 */
export type Queued = { uuid: string; after: readonly string[] }

const MIN_CARD_ROWS = 6

/**
 * How a picture's card can be sized: `columns` and `rows`, what it takes with the whole screen to
 * itself, the same wherever its prompt stands; and beside the label that opened it, from column
 * `left` on, `sideColumns` wide and `sideRows` tall.
 */
export type Sizes = { columns: number; rows: number; left: number; sideColumns: number; sideRows: number }

export class Ledger {
  /** Every transcript row drawn, by `rowIdOf`. */
  readonly rows = new Map<string, Noted>()
  seenRows = 0
  /** Set when a row was drawn that no message read so far places: `learn` the newer messages. */
  isBehind = false
  /** Counts every change of what is on screen: a card closes once its label may have left the pointer. */
  moves = 0
  /** The screen's height; a guess until the engine first says. */
  screenRows = 40
  screenColumns = 80
  /** The rows of the thumbnail Claude Code draws under the row that lists an image, by image id. */
  readonly thumbnails = new Map<number, number>()
  /** Where each message stands in the transcript, by `messageOf`; the uuid of the last one read. */
  #places = new Map<string, number>()
  #read = 0
  #lastRead: string | undefined
  /** The messages stored before each queued prompt, by `messageOf`, newest first. */
  #queued = new Map<string, readonly string[]>()
  #order: Map<string, number> | undefined
  /** The rows drawn since `startRecount`, while one runs. */
  #redrawn: Set<string> | undefined

  /** Forgets every row: another session's transcript is drawn. */
  clear () {
    this.rows.clear()
    this.thumbnails.clear()
    this.#queued.clear()
    this.forget()
    this.moves++
  }

  /**
   * Notes a transcript row before the first await, so in the transcript's order. True when a prompt
   * with labels went out of the viewport or came back: the row under its list draws its chips
   * meanwhile, and the engine would not draw that row again if it did not move.
   */
  note (e: Row) {
    if (e.viewport && e.viewport.rows !== this.screenRows) {
      this.screenRows = e.viewport.rows
      this.moves++
    }
    if (e.viewport && e.viewport.columns !== this.screenColumns) {
      this.screenColumns = e.viewport.columns
      this.moves++
    }
    const rowId = rowIdOf(e)
    this.#redrawn?.add(rowId)
    const onScreen = e.props.onScreen
    const row = this.rows.get(rowId)
    if (!row) {
      const seen = this.seenRows++
      const text = e.component === 'UserMessage' && e.props.origin.kind === 'composer' && idsIn(e.props.text).length > 0 ? e.props.text : undefined
      this.rows.set(rowId, { component: e.component, seen, drawnAt: this.seenRows, onScreen, ...(text !== undefined && { text }) })
      this.#order = undefined
      if (!this.#places.has(messageOf(rowId))) this.isBehind = true
      this.moves++
      return false
    }
    row.drawnAt = this.seenRows
    const isHidden = row.onScreen === null
    if (row.onScreen?.first !== onScreen?.first || row.onScreen?.last !== onScreen?.last || row.onScreen?.of !== onScreen?.of || isHidden !== (onScreen === null)) {
      row.onScreen = onScreen
      this.moves++
    }
    return row.text !== undefined && isHidden !== (onScreen === null)
  }

  /**
   * Starts a recount: the engine, asked to draw its rows again, draws each it still holds, on screen
   * or near it, and says where it is. It says nothing of a row it dropped (a jump to the top, the
   * ctrl+o view), and that row's last place would count as on screen for good.
   */
  startRecount () {
    this.#redrawn = new Set()
  }

  /** How many rows were drawn since the recount started; 0 until row `requestId` is among them. */
  recounted (requestId: string) {
    return this.#redrawn?.has(requestId) ? this.#redrawn.size : 0
  }

  /** Ends the recount: with `isWhole`, a row not drawn since it started is no longer on screen. */
  endRecount (isWhole: boolean) {
    const redrawn = this.#redrawn
    this.#redrawn = undefined
    if (!isWhole || !redrawn) return
    for (const [id, row] of this.rows) {
      if (!row.onScreen || redrawn.has(id)) continue
      row.onScreen = undefined
      this.moves++
    }
  }

  /**
   * A row the engine drew under a temporary id and then replaced: a prompt before it is stored
   * (`placeholder`, replaced by the very next row) and a new tool group (`collapsed-toolu_…`,
   * replaced by the next tool group row drawn or at the end of its turn). So is a prompt waiting in
   * the queue (`sift`). The engine never draws a replaced row again, so its last place on screen
   * would inflate the count of lines for good.
   */
  isReplaced (requestId: string, row: Noted) {
    if (row.isWaiting) return true
    if (requestId === 'placeholder') return this.seenRows > row.drawnAt
    if (!requestId.startsWith('collapsed-toolu_')) return false
    for (const other of this.rows.values()) {
      if ((other.component === 'TurnDuration' || other.component === 'ToolGroup') && other.seen >= row.drawnAt) return true
    }
    return false
  }

  /** The uuid a read of the messages newer than those learnt starts after; none, read the newest. */
  get lastRead () {
    return this.#lastRead
  }

  /** Learns where messages stand, read newest last: all the transcript has, or those after `lastRead`. */
  learn (messages: readonly Placed[]) {
    for (const message of messages) {
      if (message.uuid === undefined) continue
      const at = this.#read++
      this.#places.set(messageOf(message.uuid), at)
      for (const { tool_use_id } of message.toolUses) if (!this.#places.has(tool_use_id)) this.#places.set(tool_use_id, at)
      this.#lastRead = message.uuid
    }
    this.#order = undefined
  }

  /** Learns where the prompts queued while a turn ran were stored. */
  learnQueued (queued: readonly Queued[]) {
    for (const { uuid, after } of queued) this.#queued.set(messageOf(uuid), after.map(messageOf))
    this.#order = undefined
  }

  /**
   * Tells the prompts of the transcript from those in the queue, once all that is stored has been
   * learnt: the engine draws a prompt in the queue under an id of its own, another each time it is
   * drawn anew, and under the id it is stored with only when it is sent (Claude Code 2.1.337). A
   * prompt once found stored stays so when the messages are forgotten.
   */
  sift () {
    for (const [id, row] of this.rows) {
      if (row.component !== 'UserMessage') continue
      const key = messageOf(id)
      row.isStored ||= this.#places.has(key) || this.#queued.has(key)
      row.isWaiting = !row.isStored
    }
  }

  /** Whether a prompt row was drawn that neither a message nor a queued prompt learnt places. */
  hasLoosePrompt () {
    for (const [id, row] of this.rows) {
      const key = messageOf(id)
      if (row.component === 'UserMessage' && !this.#places.has(key) && !this.#queued.has(key)) return true
    }
    return false
  }

  /** Just after the newest message stored before queued prompt `key` that a read placed. */
  #queuedPlace (key: string) {
    for (const message of this.#queued.get(key) ?? []) {
      const at = this.#places.get(message)
      if (at !== undefined) return at + 0.5
    }
    return undefined
  }

  /** Forgets the messages learnt: the transcript was cut (compacted) or another one is drawn. */
  forget () {
    this.#places.clear()
    this.#read = 0
    this.#lastRead = undefined
    this.#order = undefined
  }

  /**
   * The rows in the transcript's order, by the messages and queued prompts learnt. The engine draws
   * a session it opens, or a reload, a block at a time, the newest first, each block in order, and
   * more blocks as the transcript scrolls back: so a row nothing learnt places (a turn's duration,
   * any row before the messages are read) comes right after the row drawn before it. One that opens
   * a block stands at the end of the block drawn before.
   */
  order () {
    if (this.#order) return this.#order
    let place = -1
    // The rows come in the order first drawn.
    const placed = [...this.rows].map(([id, row]) => {
      place = this.#places.get(messageOf(id)) ?? this.#queuedPlace(messageOf(id)) ?? place
      return { id, place, seen: row.seen }
    })
    placed.sort((a, b) => a.place - b.place || a.seen - b.seen)
    this.#order = new Map(placed.map(({ id }, i) => [id, i]))
    return this.#order
  }

  /**
   * The composer prompt with labels right above transcript row `rowId`, while the engine draws
   * that prompt outside the viewport (`onScreen` null). Its rows may be gone under the top row while
   * the list of its images, drawn by the engine between it and this row, still shows: the engine
   * then hit-tests nothing the prompt drew, its chips over the list included.
   */
  hiddenPromptAbove (rowId: string) {
    const order = this.order()
    const mine = order.get(rowId)
    if (mine === undefined) return undefined
    let above: string | undefined
    let aboveAt = -Infinity
    for (const [id, at] of order) {
      const row = this.rows.get(id)
      if (at < mine && at > aboveAt && row && !this.isReplaced(id, row)) {
        above = id
        aboveAt = at
      }
    }
    const row = above === undefined ? undefined : this.rows.get(above)
    return row?.text !== undefined && row.onScreen === null ? above : undefined
  }

  /** The rows the thumbnails under prompt `rowId` take. */
  #thumbnailRows (rowId: string) {
    return idsIn(this.rows.get(rowId)?.text ?? '').reduce((sum, id) => sum + (this.thumbnails.get(id) ?? 0), 0)
  }

  /** The rows between prompt `rowId` and the next row: its images, one to a row, and their thumbnails. */
  #listRows (rowId: string) {
    return idsIn(this.rows.get(rowId)?.text ?? '').length + this.#thumbnailRows(rowId)
  }

  /** The rows on screen top down, by `order`, and which of their rows show. */
  #showing () {
    const order = this.order()
    const showing = [...this.rows]
      .filter(([requestId, row]) => !!row.onScreen && !this.isReplaced(requestId, row))
      .map(([id, row]) => [id, { component: row.component, order: order.get(id)!, onScreen: row.onScreen! }] as const)
    // A row first drawn late (scrolled into view) stands where the screen's edge cuts it.
    const placeOn = ({ order, onScreen }: { order: number; onScreen: OnScreen }) =>
      onScreen.first > 0 ? -Infinity : onScreen.last < onScreen.of - 1 ? Infinity : order
    return showing.sort((a, b) => placeOn(a[1]) - placeOn(b[1]) || a[1].order - b[1].order)
  }

  /** The screen's height and its rows top down, for the debug log: `<id> <component> <first>-<last>/<of>`. */
  describe () {
    const rows = this.#showing().map(([id, { component, onScreen }]) => `${id.slice(0, 13)} ${component} ${onScreen.first}-${onScreen.last}/${onScreen.of}`)
    return `screen ${this.screenRows} rows, on it: ${rows.join(', ')}`
  }

  /**
   * Where the card of image `id`, opened by `target`, goes over the transcript. From a band chip
   * (no `prompt`): in the band, above the prompt box, where it covers no text. From a sent prompt it
   * floats, never over the label that opened it and only over rows drawn before the one it stands on
   * (one drawn later paints over it): over the rows above the prompt or under its list, whichever
   * has more room, and under the list when the prompt itself is off screen; nowhere when it fits
   * neither. Only known rows count, so the count is never too high. While the transcript is scrolled
   * back the engine writes "Jump to bottom" over the screen's last row, and a card under the list
   * stands a row higher.
   *
   * With `sizes` the card is as large wherever the prompt stands: where neither side of the prompt
   * holds it whole, it stands beside the label and the thumbnails under it, over any rows, the prompt's
   * own text included.
   */
  placeOf (id: number, target: string, prompt?: string, sizes?: Sizes): Shown | null {
    if (prompt === undefined) return { id, target, host: null, rows: 0, edge: 'last' }
    const order = this.order()
    const showing = this.#showing()
    const room = this.screenRows - BOTTOM_ROWS
    const lowest = showing.at(-1)
    const count = (list: typeof showing) => list.reduce((sum, [, row]) => sum + row.onScreen.last - row.onScreen.first + 1, 0)
    const isScrolledBack = lowest !== undefined && (lowest[1].onScreen.last < lowest[1].onScreen.of - 1 ||
      [...this.rows].some(([requestId, row]) => row.onScreen === null && order.get(requestId)! > lowest[1].order && !this.isReplaced(requestId, row)))
    // A short transcript has nothing under it down to the prompt box, but for the lists of images and
    // their thumbnails, which no row tells of; one row is kept spare. Those of the lowest prompt stand
    // between it and the empty rows.
    const isFull = isScrolledBack || showing.some(([, row]) => row.onScreen.first > 0) || [...this.rows.values()].some(row => row.onScreen === null)
    const lists = showing.reduce((sum, [requestId]) => sum + this.#listRows(requestId), 0)
    const free = isFull ? 0 : Math.max(0, room - HEADER_ROWS - count(showing) - lists - 1)
    const tail = isFull || !lowest ? 0 : this.#listRows(lowest[0])
    const lift = isScrolledBack ? 1 : -(free + tail)
    const sized = sizes && { columns: sizes.columns }
    const onLowest = (rows: number): Shown => ({ id, target, host: lowest![0], rows, edge: 'last', ...(lift !== 0 && { lift }), ...sized })

    // The thumbnails between the rows; those under the lowest one are below it.
    const between = showing.slice(0, -1).reduce((sum, [requestId]) => sum + this.#thumbnailRows(requestId), 0)
    // The card beside the label, level with it as far as the screen's edges let it: `middle` rows above
    // the lowest row's last, among the screen's `held` rows. None where it is no larger than `most`.
    const beside = (held: number, middle: number, most: number): Shown | undefined => {
      if (!sizes) return undefined
      // The screen's last row is left free even where nothing says it is scrolled back: "Jump to
      // bottom" shows as soon as the empty row under the transcript is off screen.
      const foot = isFull ? 1 : lift
      const all = Math.min(room, held) - foot
      const side = Math.min(all, sizes.sideRows)
      if (most >= Math.min(all, sizes.rows) || side <= most || side < MIN_CARD_ROWS) return undefined
      const up = Math.max(foot, Math.min(middle - Math.floor(side / 2), all + foot - side))
      return { id, target, host: lowest![0], rows: side, edge: 'last', ...(up !== 0 && { lift: up }), left: sizes.left, columns: sizes.sideColumns }
    }

    const at = showing.findIndex(([requestId]) => requestId === prompt)
    if (at === -1) {
      // A hidden prompt whose list still shows (`hiddenPromptAbove`) has its list at the top: the
      // card goes under the list, over the rows that follow the prompt, or beside its thumbnails.
      const from = order.get(prompt)
      if (from === undefined || this.rows.get(prompt)?.onScreen !== null) return null
      const below = count(showing.filter(([, row]) => row.order > from))
      const under = Math.min(room, below) - lift
      const placed = this.#thumbnailRows(prompt) > 0 ? beside(count(showing) + between + this.#listRows(prompt), below, under) : undefined
      return placed ?? (under < MIN_CARD_ROWS ? null : onLowest(under))
    }
    const message = showing[at]![1].onScreen
    // More rows than the screen holds: some are gone and the engine has not said so, on either side.
    // A card taller than its room the engine moves whole, onto the prompt.
    const gone = Math.max(0, count(showing) - room)
    // Never over the logo: Claude Code does not draw it again, and what a card leaves there stays.
    const above = message.first > 0 ? 0 : Math.min(room, count(showing.slice(0, at)) + 1 - gone)
    const below = Math.max(0, count(showing.slice(at + 1)) - gone)
    const under = Math.min(room, below) - lift - (at === showing.length - 1 ? tail : 0)
    const most = Math.max(above, under)
    const own = at < showing.length - 1 ? this.#thumbnailRows(prompt) : 0
    const placed = beside(count(showing) + between, below + own, most)
    if (placed) return placed
    if (most < MIN_CARD_ROWS) return null
    return above >= under
      ? { id, target, host: prompt, rows: above, edge: 'first', ...sized }
      : onLowest(under)
  }
}
