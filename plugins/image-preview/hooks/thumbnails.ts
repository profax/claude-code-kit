// The thumbnails Claude Code itself draws under a sent prompt: each in a frame of its own, right under
// the row that lists its image. It tells a plugin nothing of them, so their size is worked out here as
// it does, measured in Claude Code 2.1.358 in windows of 60 to 201 columns.
import type { EngineInterface } from 'claude-code'

import type { Graphics } from './terminal'

type Engine = EngineInterface
type Size = { width: number; height: number }

const MAX_ROWS = 8
const FRAME = 2
// What Claude Code takes a cell for where the terminal doesn't say.
const CELL: Size = { width: 8, height: 16 }
// A cell this wide is one of a screen with two pixels to a point: a small picture is drawn twice as large.
const DENSE_CELL = 14

const isOn = (value: string | undefined) => /^(1|true|yes|on)$/i.test(value ?? '')

/** Whether `version` is 2.1.`patch` or a later one. */
function isFrom (version: string, patch: number) {
  const [major = 0, minor = 0, last = 0] = version.split('.').map(part => parseInt(part, 10))
  return major > 2 || (major === 2 && (minor > 1 || (minor === 1 && last >= patch)))
}

/**
 * Whether Claude Code draws thumbnails in this session: in Ghostty and kitty from 2.1.353 on, in iTerm2
 * 3.7.9 outside tmux from 2.1.354 on, with a model from Anthropic itself, and wherever pictures can be drawn
 * as CLAUDE_CODE_IMAGE_THUMBNAILS says. Told once it is known how the terminal shows pictures.
 */
export async function thumbnailsIn ($: Engine): Promise<(graphics: Graphics) => boolean> {
  const [version, asked, program, programVersion, outer, tmux, ...others] = await Promise.all([
    // Not told, as of an older one: the cards then stand as over a list without thumbnails.
    $.session.version().then(told => told.version, () => '0'),
    $.env.get('CLAUDE_CODE_IMAGE_THUMBNAILS'),
    $.env.get('TERM_PROGRAM'),
    $.env.get('TERM_PROGRAM_VERSION'),
    $.env.get('LC_TERMINAL'),
    $.env.get('TMUX'),
    $.env.get('CLAUDE_CODE_USE_BEDROCK'),
    $.env.get('CLAUDE_CODE_USE_VERTEX'),
    $.env.get('CLAUDE_CODE_USE_FOUNDRY')
  ])
  const isDrawing = (graphics: Graphics) => graphics !== 'none'
  if (asked !== undefined && asked !== '') return isOn(asked) && isFrom(version, 346) ? isDrawing : () => false
  if (others.some(isOn)) return () => false
  if (program === 'iTerm.app') {
    const [major = 0, minor = 0, patch = 0] = (programVersion ?? '').split('.').map(part => parseInt(part, 10))
    return isFrom(version, 354) && (major > 3 || (major === 3 && (minor > 7 || (minor === 7 && patch >= 9)))) ? isDrawing : () => false
  }
  if (!isFrom(version, 353) || (tmux !== undefined && outer === 'iTerm2')) return () => false
  // Outside tmux only Ghostty and kitty read a file; another terminal was named by the user.
  return tmux === undefined ? graphics => graphics === 'file' : isDrawing
}

/** The size of a cell as Claude Code knows it: it has the terminal's from some moment after the start. */
export async function cellOf ($: Engine): Promise<Size> {
  const said = await $.state.get({ plugin: 'engine', key: 'cellPixels' } as never).catch(() => undefined) as { value?: Size } | undefined
  return said?.value ?? CELL
}

/** The columns and rows the thumbnail of `picture` takes, frame included, in a window `columns` wide. */
export function thumbnailOf (picture: Size, columns: number, cell: Size) {
  const widest = Math.max(1, Math.floor((columns - MAX_ROWS) / 3))
  const scale = Math.min(cell.width >= DENSE_CELL ? 2 : 1, (widest * cell.width) / picture.width, (MAX_ROWS * cell.height) / picture.height)
  const cells = (pixels: number, size: number) => Math.max(1, Math.round((pixels * scale) / size)) + FRAME
  return { columns: cells(picture.width, cell.width), rows: cells(picture.height, cell.height) }
}
