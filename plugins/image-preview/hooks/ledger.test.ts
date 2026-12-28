import { expect, test } from 'claude-code/testing'

import { Ledger } from './ledger'
import type { Row, Sizes } from './ledger'

type Lines = { first: number; last: number; of: number } | null

/** A ledger of a running session, each row noted a new one. */
function ledger (screenRows = 40) {
  const noted = new Ledger()
  noted.screenRows = screenRows
  return noted
}

const row = (requestId: string, component: Row['component'], onScreen: Lines, text = 'Done.') =>
  ({ requestId, component, surface: 'terminal', props: { text, origin: { kind: 'composer' }, onScreen } }) as unknown as Row

test('a band chip\'s card stays in the band, over no row', () => {
  expect(ledger().placeOf(1, 'band/chip:1')).toEqual({ id: 1, target: 'band/chip:1', host: null, rows: 0, edge: 'last' })
})

test('a sent prompt\'s card goes to the side of the prompt with more room', () => {
  const low = ledger()
  low.note(row('r-0', 'AssistantMessage', { first: 0, last: 19, of: 20 }))
  low.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  low.note(row('r-1', 'AssistantMessage', { first: 0, last: 2, of: 3 }))
  // 20 rows of the reply above and the prompt's own empty top row, never the logo: Claude Code does
  // not draw the logo again, and what a card leaves there stays.
  expect(low.placeOf(1, 'm-1/sent:1', 'm-1')).toEqual({ id: 1, target: 'm-1/sent:1', host: 'm-1', rows: 21, edge: 'first' })

  const high = ledger()
  high.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  high.note(row('r-1', 'AssistantMessage', { first: 0, last: 19, of: 20 }))
  // The reply's 20 rows and the four empty ones between it and the prompt box.
  expect(high.placeOf(1, 'm-1/sent:1', 'm-1')).toEqual({ id: 1, target: 'm-1/sent:1', host: 'r-1', rows: 24, edge: 'last', lift: -4 })
})

test('rows beyond what the screen holds are taken off a card\'s room: the engine moves a card too tall onto its prompt', () => {
  const noted = ledger()
  noted.note(row('r-0', 'AssistantMessage', { first: 9, last: 34, of: 35 }))
  // Gone from the screen, and the engine has not said so.
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 9, of: 10 }))
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-2', 'AssistantMessage', { first: 0, last: 4, of: 5 }))
  // 26 + 10 + 2 + 5 rows, and the screen holds 33: ten of those above the prompt may be gone. Left
  // are 26 and the prompt's own empty top row.
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1')).toMatchObject({ host: 'm-1', rows: 27, edge: 'first' })
})

test('scrolled back, a card under the prompt leaves the screen\'s last row to the engine\'s "Jump to bottom"', () => {
  const noted = ledger()
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 19, of: 30 }))
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1')).toEqual({ id: 1, target: 'm-1/sent:1', host: 'r-1', rows: 19, edge: 'last', lift: 1 })

  // The lowest row shows whole, and the next one is off the screen.
  const whole = ledger()
  whole.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  whole.note(row('r-1', 'AssistantMessage', { first: 0, last: 19, of: 20 }))
  whole.note(row('m-2', 'UserMessage', null))
  expect(whole.placeOf(1, 'm-1/sent:1', 'm-1')).toEqual({ id: 1, target: 'm-1/sent:1', host: 'r-1', rows: 19, edge: 'last', lift: 1 })
})

test('a tool group the engine drew first under its tool\'s id counts once while its turn goes on', () => {
  const noted = ledger()
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  // Claude Code 2.1.332 draws a new group once as `collapsed-toolu_…` and a fraction of a second
  // later under an id of its own, long before the turn ends; the first is never drawn again.
  noted.note(row('collapsed-toolu_01Ab', 'ToolGroup', { first: 0, last: 1, of: 2 }))
  noted.note(row('collapsed-5f0c2b1e', 'ToolGroup', { first: 0, last: 2, of: 3 }))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 1, of: 2 }))
  noted.note(row('collapsed-toolu_01Cd', 'ToolGroup', { first: 0, last: 1, of: 2 }))
  noted.note(row('collapsed-9a7d3e40', 'ToolGroup', { first: 0, last: 1, of: 2 }))
  noted.note(row('r-2', 'AssistantMessage', { first: 0, last: 9, of: 10 }))
  // Under the prompt the two groups and the two replies, 3 + 2 + 2 + 10, and the seven empty rows down
  // to the prompt box: the groups' first drawings, four rows more, would leave three.
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1')).toEqual({ id: 1, target: 'm-1/sent:1', host: 'r-2', rows: 24, edge: 'last', lift: -7 })
})

test('rows drawn a block at a time, the newest block first, stand in the transcript\'s order', () => {
  const noted = new Ledger()
  noted.screenRows = 40
  const id = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-000000000000`
  const message = (n: number, role: 'user' | 'assistant', toolUses: string[] = []) =>
    ({ role, text: '', uuid: `0000000${n}-aaaa-4bbb-8ccc-${String(n).padStart(12, '1')}`, toolUses: toolUses.map(tool_use_id => ({ tool_use_id, tool: 'Bash', input: {} })) })
  // As Claude Code 2.1.332 drew a copy of a session when it opened: the screen's block, then the
  // block above it. A prompt queued while a turn ran is no message of the transcript, nor is a
  // turn's duration row; each comes right after the row drawn before it.
  noted.note(row(id(6), 'UserMessage', { first: 0, last: 1, of: 2 }, 'yes'))
  noted.note(row(id(7), 'AssistantMessage', { first: 0, last: 1, of: 5 }))
  noted.note(row('toolu_01Queue', 'ToolUse', null))
  noted.note(row('queued-1', 'UserMessage', null, 'and this'))
  noted.note(row(id(9), 'AssistantMessage', null))
  noted.note(row('turn-2', 'TurnDuration', null))
  noted.note(row(id(1), 'AssistantMessage', null))
  noted.note(row('turn-0', 'TurnDuration', { first: 0, last: 1, of: 2 }))
  noted.note(row(id(2), 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row(id(3), 'AssistantMessage', { first: 0, last: 2, of: 3 }))
  noted.note(row(`collapsed-${id(4)}`, 'ToolGroup', { first: 0, last: 1, of: 2 }))
  noted.note(row(id(5), 'AssistantMessage', { first: 0, last: 3, of: 4 }))
  noted.note(row('turn-1', 'TurnDuration', { first: 0, last: 1, of: 2 }))
  noted.learn([message(1, 'assistant'), message(2, 'user'), message(3, 'assistant'), message(4, 'assistant'), message(5, 'assistant'), message(6, 'user'), message(7, 'assistant'), message(8, 'assistant', ['toolu_01Queue']), message(9, 'assistant')])
  // Above the image prompt only the duration row before it and its own empty top row; under it its
  // turn, the next prompt and the start of the reply: 3 + 2 + 4 + 2 + 2 + 2, less the row of
  // "Jump to bottom".
  expect(noted.placeOf(1, `${id(2)}/sent:1`, id(2))).toEqual({ id: 1, target: `${id(2)}/sent:1`, host: id(7), rows: 14, edge: 'last', lift: 1 })
  expect([...noted.order()].sort((a, b) => a[1] - b[1]).map(([requestId]) => requestId))
    .toEqual([id(1), 'turn-0', id(2), id(3), `collapsed-${id(4)}`, id(5), 'turn-1', id(6), id(7), 'toolu_01Queue', 'queued-1', id(9), 'turn-2'])
})

test('a prompt queued while a turn ran stands right after the message stored before it, not after the row drawn before it', () => {
  const noted = new Ledger()
  noted.screenRows = 48
  const id = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-000000000000`
  const uuid = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-${String(n).padStart(12, '1')}`
  // As Claude Code 2.1.332 drew a copy of a session scrolled back to a prompt with an image that
  // was queued while a turn ran: the reply under the prompt was drawn before it.
  noted.note(row('toolu_01Edit', 'ToolUse', { first: 2, last: 17, of: 18 }))
  noted.note(row(`collapsed-${id(2)}`, 'ToolGroup', { first: 0, last: 1, of: 2 }))
  noted.note(row(id(5), 'AssistantMessage', { first: 0, last: 1, of: 2 }))
  noted.note(row(id(4), 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #6]'))
  noted.note(row('toolu_01Next', 'ToolUse', { first: 0, last: 14, of: 16 }))
  noted.learn([
    { uuid: uuid(1), toolUses: [{ tool_use_id: 'toolu_01Edit' }] },
    { uuid: uuid(2), toolUses: [] },
    { uuid: uuid(3), toolUses: [] },
    { uuid: uuid(5), toolUses: [] },
    { uuid: uuid(6), toolUses: [{ tool_use_id: 'toolu_01Next' }] }
  ])
  // The queued prompt is an attachment of the session's file, stored after the tool result 3.
  noted.learnQueued([{ uuid: uuid(4), after: [uuid(3), uuid(2)] }])
  // Above the prompt the edit's 16 rows, the group's 2 and its own empty top row: the reply's 2
  // rows are under it.
  expect(noted.placeOf(6, `${id(4)}/sent:6`, id(4))).toEqual({ id: 6, target: `${id(4)}/sent:6`, host: id(4), rows: 19, edge: 'first' })
})

test('a sent prompt\'s card that fits neither side has no place', () => {
  const noted = ledger(10)
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 2, of: 3 }))
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1')).toBeNull()
})

test('a prompt with images that went off screen tells the row under its list to draw its chips', () => {
  const noted = ledger()
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 9, of: 10 }))
  expect(noted.hiddenPromptAbove('r-1')).toBeUndefined()
  expect(noted.note(row('m-1', 'UserMessage', null, '[Image #1]'))).toBe(true)
  expect(noted.hiddenPromptAbove('r-1')).toBe('m-1')
})

// A wide picture on a screen of 172 columns, its label in the list under the prompt.
const WIDE: Sizes = { columns: 156, rows: 42, left: 16, sideColumns: 156, sideRows: 42 }

test('a sent prompt\'s card is as large wherever the prompt stands on a full screen', () => {
  // The screen holds 29 rows of the transcript; the prompt's first row goes from its top to its end.
  for (let above = 3; above <= 21; above += 3) {
    const noted = ledger(36)
    noted.note(row('r-0', 'AssistantMessage', { first: 40 - above, last: 39, of: 40 }))
    noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
    noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 26 - above, of: 40 }))
    const card = noted.placeOf(1, 'm-1/sent:1', 'm-1', WIDE)
    expect(card).toEqual({ id: 1, target: 'm-1/sent:1', host: 'r-1', rows: 28, edge: 'last', lift: 1, left: 16, columns: 156 })
  }
})

test('a card that fits whole over or under its prompt covers neither, and is no wider than beside the label', () => {
  const low: Sizes = { ...WIDE, rows: 12, sideRows: 12 }
  const noted = ledger(36)
  noted.note(row('r-0', 'AssistantMessage', { first: 10, last: 24, of: 25 }))
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 11, of: 12 }))
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1', low)).toEqual({ id: 1, target: 'm-1/sent:1', host: 'm-1', rows: 16, edge: 'first', columns: 156 })
})

test('a low card beside its label stands level with it', () => {
  const noted = ledger(36)
  noted.note(row('r-0', 'AssistantMessage', { first: 10, last: 22, of: 23 }))
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 13, of: 14 }))
  // 14 rows under the prompt, half the card's 18 rows below them.
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1', { ...WIDE, rows: 18, sideRows: 18 })).toMatchObject({ host: 'r-1', rows: 18, lift: 5, left: 16 })
})

test('in a short transcript the card takes the empty rows down to the prompt box', () => {
  const noted = ledger(50)
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 5, of: 6 }))
  // Of the 43 rows five are the logo's, eight the transcript's, one the list's and one is spare.
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1', WIDE)).toMatchObject({ host: 'r-1', rows: 36, lift: -28, left: 16 })
})

test('beside a label in the middle of the text a card smaller than over the prompt is not taken', () => {
  const noted = ledger(36)
  noted.note(row('r-0', 'AssistantMessage', { first: 10, last: 27, of: 28 }))
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, 'text [Image #1]'))
  noted.note(row('r-1', 'AssistantMessage', { first: 0, last: 8, of: 9 }))
  expect(noted.placeOf(1, 'm-1/token:1', 'm-1', { ...WIDE, left: 91, sideColumns: 81, sideRows: 15 })).toMatchObject({ host: 'm-1', rows: 19, edge: 'first' })
})

test('beside its thumbnail a card is as large wherever the prompt stands, the prompt gone over the top row included', () => {
  // The thumbnail's ten rows and the list's one: 18 rows are left to the replies and the prompt.
  for (let above = 0; above <= 9; above += 3) {
    const noted = ledger(36)
    noted.thumbnails.set(1, 10)
    noted.note(row('r-0', 'AssistantMessage', above === 0 ? null : { first: 40 - above, last: 39, of: 40 }))
    noted.note(row('m-1', 'UserMessage', above === 0 ? null : { first: 0, last: 1, of: 2 }, '[Image #1]'))
    noted.note(row('r-1', 'AssistantMessage', { first: 0, last: above === 0 ? 17 : 16 - above, of: 40 }))
    const card = noted.placeOf(1, 'm-1/sent:1', 'm-1', { ...WIDE, left: 40, sideColumns: 132 })
    expect(card).toMatchObject({ host: 'r-1', edge: 'last', lift: 1, left: 40, columns: 132 })
    // Beside a prompt on screen the list's own row is not counted: the card may be a row lower.
    expect(card!.rows).toBeGreaterThanOrEqual(27)
  }
})

test('under a prompt just sent the card takes the empty rows below its thumbnail, or stands beside it', () => {
  const noted = ledger(50)
  noted.thumbnails.set(1, 10)
  noted.note(row('m-1', 'UserMessage', { first: 0, last: 1, of: 2 }, '[Image #1]'))
  // Of the 43 rows five are the logo's, two the prompt's, eleven the list's and one is spare: 24.
  const low: Sizes = { ...WIDE, rows: 20, sideRows: 20 }
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1', low)).toEqual({ id: 1, target: 'm-1/sent:1', host: 'm-1', rows: 24, edge: 'last', lift: -35, columns: 156 })
  expect(noted.placeOf(1, 'm-1/sent:1', 'm-1', { ...WIDE, left: 40, sideColumns: 132 })).toMatchObject({ host: 'm-1', rows: 37, lift: -35, left: 40, columns: 132 })
})
