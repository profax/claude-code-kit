// How the terminal shows pictures. Each plugin installs as a folder of its own, so both carry this
// file; `cargo test -p checks` keeps the two copies the same.
import type { EngineInterface } from 'claude-code'

import { run } from './system'

type Engine = EngineInterface

/** The terminal reads a picture from a file, is sent its bytes, or shows none. */
export type Graphics = 'file' | 'bytes' | 'none'

// What tmux says of the terminal outside it and of itself, as Claude Code asks it.
const ASKED = ['client_termtype', 'allow-passthrough', 'focus-events', 'window_bigger', 'client_control_mode']

/** Whether `version` starts with `major.minor` or a later one. */
function isFrom (version: string | undefined, major: number, minor: number) {
  const [, found, next = '0'] = /^(\d+)(?:\.(\d+))?/.exec(version ?? '') ?? []
  return found !== undefined && (Number(found) > major || (Number(found) === major && Number(next) >= minor))
}

/**
 * Whether tmux hands pictures on: Claude Code draws them there only with both `allow-passthrough`
 * and `focus-events` on, in a terminal it knows. iTerm2 also needs the whole window in view and
 * `allow-passthrough` at `on`, not `all`.
 */
async function isPassedByTmux ($: Engine) {
  const pane = await $.env.get('TMUX_PANE')
  if (pane === undefined) return false
  const asked = await run($, ['tmux', 'display-message', '-p', '-t', pane, ASKED.map(name => `#{${name}}`).join('\t')], { timeoutMs: 2000 })
  if (asked?.exitCode !== 0) return false
  const [terminal = '', passthrough = '', focus, isCut, isControl] = asked.stdout.replace(/\r?\n$/, '').split('\t')
  if (!['on', '1', 'all'].includes(passthrough) || focus !== '1' || isControl === '1') return false
  if (/^ghostty( |$)/.test(terminal)) return true
  if (terminal.startsWith('kitty(')) return isFrom(terminal.slice('kitty('.length), 0, 28)
  return /^iTerm2\s/.test(terminal) && isFrom(terminal.slice('iTerm2 '.length), 3, 5) && passthrough !== 'all' && isCut !== '1'
}

/**
 * How the terminal shows a picture, by what it, tmux and the user put in the environment. Ghostty
 * and kitty read a file themselves. iTerm2, any of them inside tmux, and a terminal named by
 * CLAUDE_CODE_FORCE_TERMINAL_IMAGES are sent the bytes. Inside tmux and screen the terminal's own
 * variables are still there and say nothing: screen passes no pictures on. Throws when cut off.
 */
export async function graphicsOf ($: Engine): Promise<Graphics> {
  const [program, version, term, kittyWindow, forced, tmux, screen] = await Promise.all([
    $.env.get('TERM_PROGRAM'),
    $.env.get('TERM_PROGRAM_VERSION'),
    $.env.get('TERM'),
    $.env.get('KITTY_WINDOW_ID'),
    $.env.get('CLAUDE_CODE_FORCE_TERMINAL_IMAGES'),
    $.env.get('TMUX'),
    $.env.get('STY')
  ])
  const isInside = tmux !== undefined || screen !== undefined
  if (!isInside && (program === 'ghostty' || term === 'xterm-ghostty' || term === 'xterm-kitty' || kittyWindow !== undefined)) return 'file'
  if (/^(1|true|yes|on)$/i.test(forced ?? '')) return 'bytes'
  if (screen !== undefined) return 'none'
  if (tmux !== undefined) return (await isPassedByTmux($)) ? 'bytes' : 'none'
  return program === 'iTerm.app' && isFrom(version, 3, 5) ? 'bytes' : 'none'
}
