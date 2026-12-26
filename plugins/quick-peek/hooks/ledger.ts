// What the plugin knows of the transcript: each row the engine has drawn, and how much room there
// is around a link in a reply for its card.
import type { EventOf } from 'claude-code'

import { BOTTOM_ROWS, HEADER_ROWS } from './screen'

/** The transcript rows the plugin draws or notes. */
export const TRANSCRIPT = ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup', 'CommandOutput', 'TurnDuration', 'InfoNotice'] as const
export type Transcript = Extract<EventOf['ui.render'], { component: (typeof TRANSCRIPT)[number], surface: 'terminal' }>
type OnScreen = NonNullable<Transcript['props']['onScreen']>

/**
 * A transcript row: its number among the rows in the order first drawn, how many rows had been
 * first drawn by its latest drawing, which of its lines are on screen, and a prompt's text.
 */
type Seen = { component: Transcript['component']; seen: number; drawnAt: number; onScreen: OnScreen | null | undefined; text?: string }
/**
 * Where a path's card goes: how many lines its top is from the path's line (negative is above the
 * path), or under the transcript's last line how many lines below the reply's foot, which holds
 * however tall the engine draws its Markdown; and how many of the file's lines it holds.
 */
export type Place = { top: number; lines: number } | { under: number; lines: number }
/**
 * A link in a reply: how many of the reply's lines are above it at the least, how many of the
 * file's lines its card wants, and how many are enough for it to stay where its place is certain.
 * The plugin cannot tell how tall the engine's Markdown is and counts
 * each of its blocks as one line.
 */
export type Spot = { above: number; lines: number; enough: number }

/** A row drawn after a reply: its lines, and how many there are from the reply's foot to its own. */
type Reach = { id: string; rows: number; foot: number }

/** A row's id in the ledger: its `requestId`, marked for a tool's result, drawn under its call's. */
export const rowIdOf = (e: { component: string; requestId: string }) => e.component === 'ToolResult' ? `result-${e.requestId}` : e.requestId

// Below the last transcript row, at the least: the prompt box with its hints.
const MIN_BOTTOM_ROWS = 4

export class Ledger {
  /** Every transcript row drawn, by `rowIdOf`. */
  readonly rows = new Map<string, Seen>()
  seenRows = 0
  /** Counts every change of what is on screen. */
  moves = 0
  /** The screen's height; a guess until the engine first says. */
  screenRows = 40
  /** The rows drawn since `startRecount`, while one runs. */
  #redrawn: Set<string> | undefined
  /** Worked out of the rows and kept until one changes: every row drawn asks for it of every reply with a link. */
  #replaced: Set<string> | undefined
  readonly #after = new Map<string, Reach[]>()

  #changed () {
    this.#replaced = undefined
    this.#after.clear()
  }

  /** Forgets every row: the transcript is drawn anew. */
  clear () {
    this.rows.clear()
    this.#changed()
  }

  /** Notes a transcript row before the first await, so in the transcript's order; true if it has moved. */
  note (e: Transcript) {
    if (e.viewport) this.screenRows = e.viewport.rows
    const rowId = rowIdOf(e)
    this.#redrawn?.add(rowId)
    const onScreen = e.props.onScreen
    const row = this.rows.get(rowId)
    if (!row) {
      this.moves++
      this.#changed()
      this.rows.set(rowId, { component: e.component, seen: this.seenRows++, drawnAt: this.seenRows, onScreen, ...(e.component === 'UserMessage' && { text: e.props.text }) })
      return true
    }
    if (row.drawnAt !== this.seenRows) this.#changed()
    row.drawnAt = this.seenRows
    if (row.onScreen?.first === onScreen?.first && row.onScreen?.last === onScreen?.last && row.onScreen?.of === onScreen?.of && (row.onScreen === null) === (onScreen === null)) return false
    row.onScreen = onScreen
    this.moves++
    this.#changed()
    return true
  }

  /** Whether more lines are noted as on screen than the screen holds: some rows have left it unannounced. */
  isCrowded () {
    let all = 0
    for (const [id, row] of this.rows) if (row.onScreen && !this.isReplaced(id)) all += row.onScreen.last - row.onScreen.first + 1
    return all > this.screenRows - MIN_BOTTOM_ROWS
  }

  /**
   * Starts a recount: the engine, asked to draw its rows again, draws each it still holds, on screen
   * or near it, and says where it is. It says nothing of a row it dropped (a jump to the top, the
   * ctrl+o view), and that row's last place would count as on screen for good.
   */
  startRecount () {
    this.#redrawn = new Set()
  }

  /** Ends the recount: a row not drawn since it started is no longer on screen. True if there was one. */
  endRecount () {
    const redrawn = this.#redrawn
    this.#redrawn = undefined
    let hasGone = false
    if (!redrawn?.size) return hasGone
    for (const [id, row] of this.rows) {
      if (!row.onScreen || redrawn.has(id)) continue
      row.onScreen = undefined
      hasGone = true
    }
    if (hasGone) this.#changed()
    return hasGone
  }

  /**
   * A row the engine drew under a temporary id and then replaced: a prompt before it is stored
   * (`placeholder`, replaced by the very next row) and a new tool group (`collapsed-toolu_…`,
   * replaced by the next tool group row drawn or at the end of its turn). A prompt waiting in the
   * queue has an id of its own, another each time it is drawn anew, until it is sent: the next prompt
   * row with its text replaces it. Its last place on screen would inflate the count of lines.
   */
  isReplaced (requestId: string) {
    return (this.#replaced ??= this.#findReplaced()).has(requestId)
  }

  #findReplaced () {
    const lastByText = new Map<string, number>()
    let lastGroupOrEnd = -1
    for (const row of this.rows.values()) {
      if (row.text !== undefined) lastByText.set(row.text, Math.max(row.seen, lastByText.get(row.text) ?? -1))
      if (row.component === 'TurnDuration' || row.component === 'ToolGroup') lastGroupOrEnd = Math.max(row.seen, lastGroupOrEnd)
    }
    const replaced = new Set<string>()
    for (const [id, row] of this.rows) {
      const isGone = id === 'placeholder' ? this.seenRows > row.drawnAt
        : row.text !== undefined ? lastByText.get(row.text)! >= row.drawnAt
          : id.startsWith('collapsed-toolu_') && lastGroupOrEnd >= row.drawnAt
      if (isGone) replaced.add(id)
    }
    return replaced
  }

  /**
   * How many screen lines there are at the least above the link's line and below it, or undefined
   * when the engine does not say where the reply is. A row that cannot be put above or below the
   * reply for certain counts on neither side: undercounting moves the card to the other side or
   * shortens it, overcounting would lay it over the path.
   */
  roomOf (requestId: string, above: number, slack: number) {
    const me = this.rows.get(requestId)
    const at = me?.onScreen
    if (!me || !at) return undefined
    let before = 0
    let after = 0
    let all = 0
    let isFull = false
    for (const [id, row] of this.rows) {
      const shown = row.onScreen
      if (shown === undefined || this.isReplaced(id)) continue
      // A row off screen, or one cut at the top, means the transcript fills the screen and sits at
      // its foot.
      if (shown === null || shown.first > 0) isFull = true
      if (shown === null) continue
      const rows = shown.last - shown.first + 1
      all += rows
      if (id === requestId) continue
      // A row cut at the top is the top one on screen and a row cut at the bottom the lowest one,
      // whenever they were drawn.
      if (shown.first > 0 || (shown.last === shown.of - 1 && row.seen < me.seen)) before += rows
      else after += rows
    }
    // More lines than the screen holds: the engine has dropped some noted rows without saying so (a
    // rewind), and no row but the reply's own can be trusted.
    if (all + (isFull ? 0 : HEADER_ROWS) > this.screenRows - MIN_BOTTOM_ROWS) {
      before = 0
      after = 0
      isFull = true
    }
    // A short transcript sits at the top, with nothing under it down to the prompt box; one line is
    // kept spare.
    const free = isFull ? 0 : Math.max(0, this.screenRows - BOTTOM_ROWS - HEADER_ROWS - all - 1)
    // Never over the logo: Claude Code does not draw it again, and what a card leaves there stays.
    const up = Math.max(0, above - at.first) + (at.first > 0 ? 0 : before)
    const own = Math.max(0, at.last - above - slack)
    // The engine draws some rows it tells no plugin of, such as a Stop hook's words. When the known
    // ones do not fill a full screen, such a row may be right under the reply, and how far down the
    // rows after it are is not known.
    const isShort = isFull && all < this.screenRows - BOTTOM_ROWS
    const down = own + (at.last < at.of - 1 || isShort ? 0 : after + free)
    // Rows drawn after the reply, and the reply's own lines below the path, paint over a card under
    // the path: the only clear room there is below the transcript's last line.
    const under = { after, rows: free }
    return { up, own, down, under }
  }

  /**
   * The card goes above the path, and where it does not fit there, below: over the reply's own
   * lines, under the end of the transcript, or right under the path past the reply's foot, where the
   * rows drawn after the reply draw it again over themselves (`copiesIn`). Past the foot its place
   * rests on the engine having told of every row, so a card that has enough lines over the path or on
   * the reply's own stays there, shorter. Fitting nowhere, it takes the larger side, its heading and
   * as many of the file's lines as fit. Above the path when the reply's place on screen is not known.
   */
  placeOf (requestId: string, spot: Spot, slack: number): Place {
    const rows = 1 + spot.lines
    const room = this.roomOf(requestId, spot.above, slack)
    if (!room || room.up >= rows) return { top: -rows, lines: spot.lines }
    if (room.own >= rows) return { top: 1, lines: spot.lines }
    const certain = Math.max(room.up, room.own)
    if (certain > spot.enough) return room.up >= room.own ? { top: -certain, lines: certain - 1 } : { top: 1, lines: certain - 1 }
    if (room.under.rows >= rows) return { under: room.under.after, lines: spot.lines }
    if (room.down >= rows) return { top: 1, lines: spot.lines }
    // With no room above, the row above may be the logo's.
    const isUp = room.up > 0 && room.up >= room.down
    const held = Math.max(1, isUp ? room.up : room.down)
    return { top: isUp ? -held : 1, lines: held - 1 }
  }

  /**
   * The rows drawn after a reply, each with how many lines there are from the reply's foot to the
   * row's own foot: the rows one under another down the screen, none off it and none cut at its top.
   * Empty while the reply's foot is not on screen.
   */
  after (requestId: string) {
    const known = this.#after.get(requestId)
    if (known) return known
    const me = this.rows.get(requestId)
    const reach: Reach[] = []
    this.#after.set(requestId, reach)
    if (!me?.onScreen || me.onScreen.last !== me.onScreen.of - 1) return reach
    let foot = 0
    for (const [id, row] of this.rows) {
      if (row.seen <= me.seen || row.onScreen === undefined || this.isReplaced(id)) continue
      if (row.onScreen === null || row.onScreen.first > 0) break
      foot += row.onScreen.of
      reach.push({ id, rows: row.onScreen.of, foot })
    }
    return reach
  }
}
