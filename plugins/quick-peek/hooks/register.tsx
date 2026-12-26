// The paths in a reply become links: under the pointer the terminal shows a card by the path (name,
// size, age, and for code its first lines), and a click shows what the file is for: a project's code
// beside the transcript, a page, a picture or a document in its program. What may be a program, a folder
// and a file with no program for it a click shows in the file manager, and an Alt-click any path.
// Terminal only. Based on quick-peek from better-claude (MIT, ../LICENSE).
import type { Elements, EngineInterface, Register, RenderElement } from 'claude-code'

import { addressOf, forgetManager, forgetRoom, hasRoom, isAltAnswered } from './beside'
import { checkConflicts } from './conflicts'
import { widthOf, wrap } from './markdown'
import type { Row } from './markdown'
import { forgetOpeners, openerOf } from './opening'
import { nameOf } from './paths'
import { fit, forgetPictures } from './picture'
import { forgetPlans, planOf } from './plan'
import type { DrawnItem, Measured, Plan, Target } from './plan'
import { closeWindow, forgetWindow, openWindow } from './popup'
import { Ledger, rowIdOf, TRANSCRIPT } from './ledger'
import type { Place, Spot, Transcript } from './ledger'
import { sizeOf } from './size'
import { forgetSystem, show, systemOf } from './system'

type Engine = EngineInterface
type Ui = Elements['terminal']
type Message = Extract<Transcript, { component: 'AssistantMessage' }>

// The sign before a reply, as the engine draws it: a Mac has one of its own.
const MAC_BULLET = '⏺'
const BULLET = '●'
const BULLET_COLUMNS = 2
// The engine draws each block of a reply under a blank row, a part of the block's own lines.
const REPLY_MARGIN = 1
const CARD_COLUMNS = 100
// The most rows a picture takes on a card, and the fewest it is shown in.
const PICTURE_ROWS = 24
// With these a picture is large enough not to reach past its reply for more.
const ENOUGH_PICTURE_ROWS = 12
const MIN_PICTURE_ROWS = 3
// The most base64 of pictures on a row's own cards, and on those of other replies over it: the engine
// draws nothing of a tree whose pictures pass 2 MiB. A path cut by the reply's edge has a card for
// each part, each with the picture.
const SENT_CHARACTERS = Math.floor(1024 * 1024 * 4 / 3)
// A picture narrower than this leaves room beside it for the file's name, and for the longest line about a click.
const MIN_TITLE_COLUMNS = 27

// What the plugin knows of the transcript rows, and the replies with links: where their links are,
// how far off the count of lines above them may be, and where their cards stand now.
const ledger = new Ledger()
const linked = new Map<string, { spots: Spot[]; slack: number; placed: string; cards: Card[]; copied: string }>()
// By row, the cards of the replies above it that its latest drawing drew again, one text for each reply;
// and the rows being drawn, each with the count of its latest drawing.
const copies = new Map<string, Map<string, string>>()
const drawing = new Map<string, number>()
let drawings = 0
// The hover group of each card, short: a group's name holds 64 characters at most.
const scopes = new Map<string, string>()
// The picture a window shows for each path drawn as a link.
const windows = new Map<string, string>()

// What the debug log has been told already: a failure that stays would be written at every
// drawing of a reply. A hundred distinct ones are plenty to go on.
const logged = new Set<string>()

/** Puts `text` in the debug log, the first time only. */
function logOnce ($: Engine, text: string) {
  if (logged.has(text) || logged.size >= 100) return
  logged.add(text)
  $.ui.log(text, { to: 'debug' })
}

function forget () {
  forgetRoom()
  ledger.clear()
  linked.clear()
  copies.clear()
  scopes.clear()
  windows.clear()
  forgetWindow()
}

const ago = (ms: number) => {
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000))
  const [value, unit] = seconds < 60 ? [seconds, 's'] : seconds < 3600 ? [Math.round(seconds / 60), 'm'] : seconds < 86400 ? [Math.round(seconds / 3600), 'h'] : [Math.round(seconds / 86400), 'd']
  return `${value}${unit} ago`
}

/** `name`, wider than `room` columns, cut in its middle to fit: its end tells the kind of file. */
function shortened (name: string, room: number) {
  const chars = [...name]
  let tail = ''
  while (widthOf(chars.at(-1)! + tail) <= (room - 1) / 2) tail = chars.pop()! + tail
  let head = ''
  while (widthOf(`${head}${chars[0]!}…${tail}`) <= room) head += chars.shift()!
  return `${head}…${tail}`
}

// What Alt-click does with any path, and a click with what it does not open. Short: the line has to fit
// MIN_TITLE_COLUMNS.
const SHOWN = 'show in folder'

const titled = (...parts: string[]) => ` ${parts.join(' · ')} `

/**
 * What a card says of a click and of an Alt-click, which is named only where it `isAnswered`. Nothing
 * while the system is asked whether it has a program for the file.
 */
function clicksOf (target: Target, isBeside: boolean, isAnswered: boolean) {
  const alt = `Alt-click: ${SHOWN}`
  if (isBeside) return ['click: open beside', ...(isAnswered ? [alt] : [])]
  if (target.isOpened === undefined) return []
  return target.isOpened ? ['click: open', alt] : [`click: ${SHOWN}`]
}

/**
 * A card's title. Over a picture `columns` wide it is no wider than the picture, so the card has no
 * empty side: it drops what the `clicks` do, then the file's age, then the middle of a long name.
 */
function titleOf (target: Target, clicks: string[], columns = Infinity) {
  const name = nameOf(target.path) || target.path
  const what = target.stat.kind === 'dir' ? 'folder' : sizeOf(target.stat.size)
  const parts = [name, what, ago(target.stat.mtimeMs)]
  const said = clicks.length > 0 ? [[clicks.join(', ')], [clicks[0]!], []] : [[]]
  const fitting = said.map(more => titled(...parts, ...more)).find(title => widthOf(title) <= columns)
  if (fitting !== undefined) return fitting
  const short = titled(name, what)
  const room = Math.max(columns, MIN_TITLE_COLUMNS)
  return widthOf(short) <= room ? short : titled(shortened(name, room - widthOf(titled('', what))), what)
}

/** The lines the `clicks` take under a title over a picture `columns` wide: none where the title holds them all. */
function hintsOf (target: Target, clicks: string[], columns: number) {
  const all = clicks.join(', ')
  if (clicks.length === 0 || titleOf(target, clicks, columns).endsWith(` · ${all} `)) return []
  return (widthOf(titled(all)) <= Math.max(columns, MIN_TITLE_COLUMNS) ? [all] : clicks).map(said => titled(said))
}

/**
 * The cells of the target's picture on a card at most `width` wide with `lines` under its title, and the
 * lines there that say what the clicks do: they take theirs from the picture, unless too little of it is left.
 */
function pictured (target: Target, clicks: string[], width: number, lines: number) {
  const { width: wide, height } = target.picture!
  const sized = (rows: number) => fit(wide, height, Math.min(width, CARD_COLUMNS), Math.min(rows, PICTURE_ROWS))
  const least = Math.min(MIN_PICTURE_ROWS, sized(PICTURE_ROWS).rows)
  // A picture made lower is narrower too, and may need another line.
  for (let count = 0; count <= clicks.length && lines - count >= least; count++) {
    const cells = sized(lines - count)
    const hints = hintsOf(target, clicks, cells.columns)
    if (cells.rows + hints.length <= lines) return { cells, hints }
  }
  return lines >= least ? { cells: sized(lines), hints: [] } : undefined
}

const placedOf = (requestId: string, spots: Spot[], slack: number) => JSON.stringify(spots.map(spot => ledger.placeOf(requestId, spot, slack)))

/**
 * A row has moved: the replies whose cards now belong elsewhere are drawn again. The engine does
 * not otherwise redraw a reply that has not itself changed, while the room above it shrinks as it
 * is pushed up.
 */
function redrawMoved ($: Engine, requestId: string) {
  for (const [id, card] of linked) {
    if (id === requestId || (placedOf(id, card.spots, card.slack) === card.placed && reachOf(id) === card.copied)) continue
    $.ui.invalidate('ui.render')
    return
  }
}

// The engine draws its rows again within a tenth of a second of being asked; the rest is for a busy
// machine.
const RECOUNT_MS = 250
let isRecounting = false
// The ledger's `moves` when a recount that found no row gone started: until a row moves, the next
// would find none either.
let recountedAt = -1

/**
 * Learns which rows are on screen now, once more are noted than it holds, and has the cards placed by
 * them.
 */
async function recount ($: Engine) {
  if (isRecounting || recountedAt === ledger.moves || !ledger.isCrowded()) return
  isRecounting = true
  const startedAt = ledger.moves
  ledger.startRecount()
  try {
    $.ui.invalidate('ui.render')
    await $.clock.sleep(RECOUNT_MS)
  } finally {
    isRecounting = false
    if (ledger.endRecount()) $.ui.invalidate('ui.render')
    else recountedAt = startedAt
  }
  // A row drawn by this recount may have left the screen before its end.
  await recount($)
}

const reachOf = (requestId: string) => JSON.stringify(ledger.after(requestId))

/** The cards of the reply `id` that lie over the rows drawn after it: by row, how far over its foot each ends. */
function reachingFrom (id: string) {
  const reaching = new Map<string, { card: Card; bottom: number }[]>()
  const cards = linked.get(id)?.cards ?? []
  for (const row of cards.length > 0 ? ledger.after(id) : []) {
    const over = cards.flatMap(card => {
      // A card under the transcript's last line lies under the rows drawn after the reply.
      if (card.top === undefined || !card.isExact) return []
      // From the path's line: the row's foot, and its top.
      const bottom = card.below + 1 + row.foot
      const top = bottom - row.rows
      return card.top >= bottom || card.top + card.rows <= top ? [] : [{ card, bottom: bottom - card.top - card.rows }]
    })
    if (over.length > 0) reaching.set(row.id, over)
  }
  return reaching
}

/** What of `over` shows on the screen, but for the titles: a file's age in them changes every second. */
const drawnAs = (over: { card: Card; bottom: number }[]) =>
  JSON.stringify(over.map(({ card, bottom }) => [card.scope, bottom, card.rows, card.left, card.width, card.hints, card.source, card.picture?.file]))

/**
 * The cards of other replies that reach over the row `rowId`, drawn again by it: a row paints
 * over every card drawn before it, so the copy the latest row draws lies over all the text in its
 * place. Each copy stands against the row's foot. Notes in `noted` what is drawn, by reply.
 */
function copiesIn (ui: Ui, rowId: string, noted: Map<string, string>) {
  const boxes: RenderElement[] = []
  let sent = 0
  for (const id of linked.keys()) {
    const over = reachingFrom(id).get(rowId)
    if (!over) continue
    noted.set(id, drawnAs(over))
    for (const { card, bottom } of over) {
      sent += card.picture?.png?.length ?? 0
      if (sent <= SENT_CHARACTERS) boxes.push(cardBox(ui, card, { bottom, left: card.left }))
    }
  }
  return boxes
}

/**
 * The reply `id` has been read and drawn: a row drawn before that has its cards missing or where they
 * no longer are, and the rows are drawn again. A row still being drawn will see them where they are now.
 * Asked once for each change: a row the engine has dropped without saying so is never drawn again.
 */
function redrawCopies ($: Engine, id: string) {
  const reaching = reachingFrom(id)
  let isAsking = false
  for (const [rowId, noted] of copies) {
    if (drawing.has(rowId) || !ledger.rows.get(rowId)?.onScreen) continue
    const over = reaching.get(rowId)
    const wanted = over && drawnAs(over)
    if (noted.get(id) === wanted) continue
    if (wanted === undefined) noted.delete(id)
    else noted.set(id, wanted)
    isAsking = true
  }
  if (isAsking) $.ui.invalidate('ui.render')
}

/**
 * The count of a reply's lines as it is drawn: the line being drawn, at the least; the base64 of the
 * pictures on its cards; whether the engine has drawn Markdown of unknown height before it; whether
 * Claude Code has room to show a file beside the transcript, and answers an Alt-click on a link to
 * one; where a link's card goes; and every link in order.
 */
type Layout = { requestId: string; row: number; sent: number; isUnknown: boolean; hasRoom: boolean; isAltAnswered: boolean; x: number; place: (spot: Spot) => Place; spots: Spot[]; cards: Card[] }
/**
 * A card as a row drawn after its path draws it again: where it stands against the path's line
 * (`top`, `rows`) or under the transcript (`under` lines below the reply's foot), its column from
 * the reply's left edge, and how many lines of the reply are under the path's line, which is known
 * unless the engine draws Markdown of unknown height both above the path and below it.
 */
type Card = { scope: string; top?: number; under?: number; rows: number; left: number; width: number; title: string; hints: string[]; source?: string; picture?: Shown; first: number; path: string; line: number; below: number; isAfterUnknown: boolean; isBeforeUnknown: boolean; isExact: boolean }
/** A picture on a card: the PNG the terminal reads, or is sent as `png`, and the cells it takes. */
type Shown = { file: string; png?: string; columns: number; rows: number }

/** `text` with spaces after it up to `width` cells. */
const padded = (text: string, width: number) => text + ' '.repeat(Math.max(0, width - widthOf(text)))

/**
 * A file's lines from `first` on, numbered, every row written to `width`: the card lies over the
 * transcript, which shows through each cell left unwritten. The numbers are drawn here, not by
 * `Code`, to know how wide they are.
 */
function numbered ({ Box, Code, Text }: Ui, source: string, first: number, width: number, path: string) {
  const lines = source.split('\n')
  const digits = String(first + lines.length - 1).length
  return (
    <Box flexDirection="row">
      <Text dimColor>{lines.map((_, i) => `${String(first + i).padStart(digits)} `).join('\n')}</Text>
      <Code source={lines.map(line => padded(line, width - digits - 1)).join('\n')} path={path} wrap="truncate-end" />
    </Box>
  )
}

/** The hover group of one part of one link of a reply. */
function scopeOf (requestId: string, link: number, part: number) {
  const key = `${requestId}:${link}:${part}`
  let scope = scopes.get(key)
  if (scope === undefined) scopes.set(key, (scope = `card${scopes.size}`))
  return scope
}

/**
 * A card at `at` against its parent: its title and what the clicks do on the theme's subtle fill, and a file's lines on the
 * fill of a prompt, every cell written. Shown while any member of its hover group is under the
 * pointer.
 */
function cardBox (ui: Ui, card: Card, at: { top?: number; bottom?: number; left: number }) {
  const { Box, Image, Text } = ui
  const picture = card.picture
  const side = picture ? card.width - picture.columns : 0
  return (
    <Box position="absolute" {...at} width={card.width} flexDirection="column" backgroundColor="userMessageBackground" display="none" hover={{ display: 'flex', scope: card.scope }}>
      <Text color="text" backgroundColor="subtle" wrap="truncate-end">{padded(card.title, card.width)}</Text>
      {card.hints.map(hint => <Text color="text" backgroundColor="subtle" wrap="truncate-end">{padded(hint, card.width)}</Text>)}
      {card.source !== undefined && numbered(ui, card.source, card.first, card.width, card.path)}
      {picture && (
        <Box flexDirection="row">
          <Image source={picture.png === undefined ? { file: picture.file, format: 'png' } : { png: picture.png }} columns={picture.columns} rows={picture.rows} alt=" " />
          {side > 0 && <Text>{Array.from({ length: picture.rows }, () => ' '.repeat(side)).join('\n')}</Text>}
        </Box>
      )}
    </Box>
  )
}

/** A paragraph's rows at `width`: text in its own style, each part of a path a `Client` of its own. */
function drawRows (ui: Ui, rows: Row[], width: number, targets: Target[], parts: Map<number, number>, layout: Layout) {
  const { Box, Client, Link, Text } = ui
  return rows.map(row => {
    const above = layout.row++
    let column = 0
    return (
      <Box flexDirection="row">
        {row.length === 0 && <Text> </Text>}
        {row.map(run => {
          const at = column
          column += widthOf(run.text)
          const { bold, italic, strike, code, href } = run.style
          if (run.link === undefined) {
            // The engine draws a link blue for the theme, `remember` in each of its themes, and
            // one in a code span in the span's color.
            const style = { bold, italic, strikethrough: strike, ...(code ? { color: 'permission' } : href !== undefined && { color: 'remember' }) }
            return href === undefined ? <Text {...style}>{run.text}</Text> : <Text {...style}><Link href={href}>{run.text}</Link></Text>
          }
          const part = parts.get(run.link) ?? 0
          parts.set(run.link, part + 1)
          const target = targets[run.link]!
          if (target.window !== undefined) windows.set(target.path, target.window)
          const props = { label: run.text, path: target.path, ...(target.window !== undefined && { isWindowed: true }), ...(bold && { bold }), ...(italic && { italic }), ...(strike && { strike }) }
          // The terminal opens the card itself while the pointer is on the path, moved left far
          // enough to end inside the reply. A card that does not fit the screen it shifts whole,
          // onto the path itself: so `placeOf` picks where the card goes.
          const excerpt = target.code
          // A wide, low picture fills the reply's width in fewer rows than it may take.
          const isBeside = layout.hasRoom && target.isViewed === true
          const clicks = clicksOf(target, isBeside, layout.isAltAnswered)
          const whole = target.picture && pictured(target, clicks, width, PICTURE_ROWS + clicks.length)
          const lines = excerpt?.rows ?? (whole ? whole.cells.rows + whole.hints.length : 0)
          const spot = { above, lines, enough: whole ? Math.min(lines, ENOUGH_PICTURE_ROWS) : lines }
          layout.spots.push(spot)
          const place = layout.place(spot)
          const source = excerpt && place.lines > 0 ? excerpt.source.split('\n').slice(0, place.lines).join('\n') : undefined
          const shown = whole && pictured(target, clicks, width, place.lines)
          const png = target.picture?.png
          const isSent = layout.sent + (png?.length ?? 0) <= SENT_CHARACTERS
          const picture = shown && isSent ? { file: target.picture!.file, ...(png !== undefined && { png }), ...shown.cells } : undefined
          const hints = picture && shown ? shown.hints : []
          if (picture) layout.sent += png?.length ?? 0
          const title = titleOf(target, hints.length > 0 ? [] : clicks, picture?.columns)
          const cardWidth = Math.min(Math.max(...[title, ...hints].map(widthOf), excerpt ? CARD_COLUMNS : picture?.columns ?? 0), width)
          const left = Math.max(-at, Math.min(0, width - at - cardWidth))
          const scope = scopeOf(layout.requestId, run.link, part)
          const drawn: Card = {
            scope, ...('under' in place ? { under: place.under } : { top: place.top }), rows: 1 + hints.length + (source === undefined ? 0 : source.split('\n').length) + (picture?.rows ?? 0), left: layout.x + at + left, width: cardWidth,
            title, hints, ...(source !== undefined && { source }), ...(picture && { picture }), first: excerpt?.first ?? 1, path: target.path, line: above, below: 0, isAfterUnknown: layout.isUnknown, isBeforeUnknown: false, isExact: true
          }
          layout.cards.push(drawn)
          return (
            <Box key={`card:${run.link}:${part}`} hover={{ scope }}>
              {isBeside
                ? <Text color="permission" underline bold={bold} italic={italic} strikethrough={strike}><Link href={addressOf(target.path, target.line)}>{run.text}</Link></Text>
                : <Client key={`path:${run.link}:${part}`} module="./link.tsx" props={props} />}
            </Box>
          )
        })}
      </Box>
    )
  })
}

/**
 * The lines the engine draws paragraphs and lists in at `width`, wrapped as the plugin wraps its
 * own (`drawRows`, `drawList`).
 */
function measuredRows (blocks: Measured[], width: number) {
  const itemRows = (list: DrawnItem[], at: number): number => list.reduce((sum, item, i) => {
    const indent = widthOf(item.marker) + 1
    return sum + (i > 0 && item.gap > 0 ? 1 : 0) + wrap(item.runs, at - indent).length + itemRows(item.children, at - indent)
  }, 0)
  return blocks.reduce((sum, block, i) => sum + (i > 0 && block.gap > 0 ? 1 : 0) + (block.kind === 'paragraph' ? wrap(block.runs, width).length : itemRows(block.items, width)), 0)
}

function drawList (ui: Ui, list: DrawnItem[], width: number, targets: Target[], parts: Map<number, number>, layout: Layout): RenderElement[] {
  const { Box, Text } = ui
  return list.map((item, i) => {
    const indent = widthOf(item.marker) + 1
    const marginTop = i > 0 && item.gap > 0 ? 1 : 0
    layout.row += marginTop
    layout.x += indent
    const rows = drawRows(ui, wrap(item.runs, width - indent), width - indent, targets, parts, layout)
    const children = drawList(ui, item.children, width - indent, targets, parts, layout)
    layout.x -= indent
    return (
      <Box flexDirection="row" marginTop={marginTop}>
        <Box minWidth={indent} flexShrink={0}><Text>{item.marker}</Text></Box>
        <Box flexDirection="column" width={width - indent}>
          {rows}
          {children}
        </Box>
      </Box>
    )
  })
}

function drawWith (ui: Ui, e: Message, plan: Plan, bullet: string, layout: Layout) {
  const { Box, Markdown, Text } = ui
  const width = Math.max(10, (e.viewport?.columns ?? 80) - BULLET_COLUMNS)
  const parts = new Map<number, number>()
  const drawn = plan.parts.map((part, i) => {
    const top = layout.row
    const marginTop = i > 0 && part.gap > 0 ? 1 : 0
    layout.row += marginTop
    if (part.kind === 'markdown') {
      const measured = part.measure && measuredRows(part.measure, width)
      layout.row += measured ?? 1
      if (measured === undefined) {
        layout.isUnknown = true
        for (const card of layout.cards) card.isBeforeUnknown = true
      }
      return { top, cards: [], element: <Box marginTop={marginTop}><Markdown text={part.text} /></Box> }
    }
    const before = layout.cards.length
    const rows = part.kind === 'paragraph' ? drawRows(ui, wrap(part.runs, width), width, plan.targets, parts, layout) : drawList(ui, part.items, width, plan.targets, parts, layout)
    return { top, cards: layout.cards.slice(before), element: <Box flexDirection="column" marginTop={marginTop}>{rows}</Box> }
  })
  return (
    <Box flexDirection="row" marginTop={REPLY_MARGIN}>
      <Box minWidth={BULLET_COLUMNS} flexShrink={0}>{e.props.isFirstOfReply && <Text color="text">{bullet}</Text>}</Box>
      <Box flexDirection="column" width={width}>{withCards(ui, drawn)}</Box>
    </Box>
  )
}

/**
 * The parts of a reply with each card after every part from its path's on, so it lies over them:
 * a row paints over every card drawn before it. It stands against the top of its path's part,
 * where the count of lines is exact even under the engine's Markdown of unknown height.
 */
function withCards (ui: Ui, drawn: { top: number; cards: Card[]; element: RenderElement }[]) {
  const { Box } = ui
  let tail: RenderElement[] = []
  for (const { top, cards, element } of [...drawn].reverse()) {
    tail = [element, ...tail]
    if (cards.length === 0) continue
    const at = (card: Card) => (card.top === undefined ? { bottom: -(card.under ?? 0) - card.rows } : { top: card.line - top + card.top })
    tail = [<Box flexDirection="column">{tail}{cards.map(card => cardBox(ui, card, { ...at(card), left: card.left - BULLET_COLUMNS }))}</Box>]
  }
  return tail
}

/**
 * A reply is drawn twice: once to count its lines, then with the cards in their places. Lines on
 * screen beyond the count were added by the engine's Markdown, and where they are is not known.
 */
function draw (ui: Ui, e: Message, plan: Plan, bullet: string, isAnswered: boolean) {
  const isRoomy = hasRoom(e.viewport?.columns ?? 80)
  const counted: Layout = { requestId: e.requestId, row: REPLY_MARGIN, sent: 0, isUnknown: false, hasRoom: isRoomy, isAltAnswered: isAnswered, x: BULLET_COLUMNS, place: spot => ({ top: -1 - spot.lines, lines: spot.lines }), spots: [], cards: [] }
  drawWith(ui, e, plan, bullet, counted)
  const slack = Math.max(0, (e.props.onScreen?.of ?? 0) - counted.row)
  const layout: Layout = { requestId: e.requestId, row: REPLY_MARGIN, sent: 0, isUnknown: false, hasRoom: isRoomy, isAltAnswered: isAnswered, x: BULLET_COLUMNS, place: spot => ledger.placeOf(e.requestId, spot, slack), spots: [], cards: [] }
  const drawn = drawWith(ui, e, plan, bullet, layout)
  // The lines the count missed are all above the path or all below it, unless the card is inexact.
  for (const card of layout.cards) {
    card.below = layout.row - 1 - card.line + (card.isBeforeUnknown ? slack : 0)
    card.isExact = !(card.isAfterUnknown && card.isBeforeUnknown)
  }
  linked.set(e.requestId, { spots: layout.spots, slack, placed: placedOf(e.requestId, layout.spots, slack), cards: layout.cards, copied: reachOf(e.requestId) })
  return drawn
}

/** A transcript row: a reply the plugin can read with its paths as links, any other row the engine's. */
async function drawRow ($: Engine, e: Transcript, next: (e: Transcript) => Promise<RenderElement>) {
  if (e.component !== 'AssistantMessage' || e.props.isSummary) return next(e)
  // A reply the plugin can't read is the engine's to draw.
  const plan = await planOf($, e.props.text).catch(error => {
    logOnce($, `reading a reply failed: ${error instanceof Error ? error.message : String(error)}`)
    return null
  })
  if (!plan) {
    linked.delete(e.requestId)
    return next(e)
  }
  // A question is cut off only with this drawing, which another then replaces.
  const system = await systemOf($).catch(() => undefined)
  const isAnswered = system !== undefined && plan.targets.some(target => target.isViewed) && (await isAltAnswered($, system).catch(() => false))
  const drawn = await next(e)
  return swap(drawn, draw($.ui.resolve(e), e, plan, system === 'macos' ? MAC_BULLET : BULLET, isAnswered))
}

/** The tree from `next` with the engine's node replaced by `mine`: what other plugins drew around it stays. */
function swap (drawn: RenderElement, mine: RenderElement): RenderElement {
  let isSwapped = false
  const walk = (node: unknown): unknown => {
    if (isSwapped || node === null || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map(walk)
    const element = node as { type?: unknown; children?: unknown[] }
    if (element.type === 'engine') {
      isSwapped = true
      return mine
    }
    return Array.isArray(element.children) ? { ...element, children: element.children.map(walk) } : node
  }
  const out = walk(drawn) as RenderElement
  return isSwapped ? out : mine
}

/** Opens the path where a click opens it and Alt is not held, else shows it in the file manager. */
async function reveal ($: Engine, path: string, isAlt: boolean) {
  // Asked as the file is now, not as it was when its card was drawn.
  const opener = isAlt ? undefined : await openerOf($, path)
  await show($, path, opener === undefined, opener)
}

/** Says that this plugin loaded, so that the kit's other one doesn't ask for it. Never throws. */
async function sayLoaded ($: Engine) {
  await $.state.set({ plugin: 'quick-peek', key: 'isLoaded' }, true).catch(() => undefined)
}

export const register: Register = (on) => {
  // After /clear or a change of session the transcript is drawn anew, and the rows that were on
  // screen do not come back.
  on('session.end', async ($, e, next) => {
    const result = await next(e)
    forget()
    return result
  })

  // The rows noted by now are the new session's: the engine draws a resumed session before it starts.
  on('session.start', async ($, e, next) => {
    forgetSystem()
    forgetManager()
    const result = await next(e)
    forgetPlans()
    forgetOpeners()
    forgetPictures()
    // Not awaited: the list of plugins takes a second, and the session must not wait for it.
    if (e.isInteractive) void sayLoaded($).then(() => checkConflicts($))
    return result
  })

  on('ui.message', async ($, e, next) => {
    const result = await next(e)
    if (!e.element.startsWith('path:')) return result
    const data = e.data as { path?: unknown; isOver?: unknown; isClicked?: unknown; isAlt?: unknown } | null
    if (typeof data?.path === 'string' && typeof data.isOver === 'boolean') {
      const target = `${e.requestId}/${e.element}`
      const file = windows.get(data.path)
      if (!data.isOver) closeWindow(target)
      else if (file !== undefined) void openWindow($, target, file).then(why => { if (why !== undefined) logOnce($, `no window: ${why}; the next is tried in five minutes`) })
      return result
    }
    // A window left open would lie over the program the click opens.
    if (data?.isClicked === true) closeWindow()
    // A module unloaded meanwhile ends the wait: the click is lost with it.
    if (typeof data?.path === 'string' && data.isClicked === true) void reveal($, data.path, data.isAlt === true).catch(() => undefined)
    return result
  })

  // Off fullscreen the terminal reports no pointer: the engine draws the reply as it is. The other
  // transcript rows are only noted: they tell how much room there is above a link and below it.
  on('ui.render', { component: [...TRANSCRIPT] }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.viewport?.isFullscreen !== true) return next(e)
    if (ledger.note(e)) {
      redrawMoved($, e.requestId)
      // A module unloaded meanwhile ends the wait: it has no card left to place.
      void recount($).catch(() => undefined)
    }
    const ui = $.ui.resolve(e)
    const rowId = rowIdOf(e)
    const count = ++drawings
    drawing.set(rowId, count)
    let drawn: RenderElement
    let boxes: RenderElement[]
    try {
      drawn = await drawRow($, e, next)
      const noted = new Map<string, string>()
      boxes = copiesIn(ui, rowId, noted)
      // An earlier drawing of the row, which the engine has replaced, may end after a later one.
      if (drawing.get(rowId) === count) copies.set(rowId, noted)
    } finally {
      if (drawing.get(rowId) === count) drawing.delete(rowId)
    }
    if (e.component === 'AssistantMessage') redrawCopies($, e.requestId)
    if (boxes.length === 0) return drawn
    const { Box } = ui
    return <Box flexDirection="column">{drawn}{boxes}</Box>
  })
}
